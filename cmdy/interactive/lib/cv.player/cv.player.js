// cvweb.js
//
// A plain-script (non-module) Cavalry Web Player wrapper built around one
// idea: `player.add()` only *binds* a property on your own config object to
// a Cavalry attribute. It never builds any UI. That means dat.gui, a raw
// <input> with addEventListener, a p5.js draw() loop, or anything else that
// can set a property on a plain object all work identically — the player
// doesn't know or care which one did it.
//
// Binding is one-way: your config drives Cavalry, not the other way round.
// Every animation frame, cvweb checks each bound property for a change and
// pushes it into the scene if one occurred.
//
//   <script src="cvweb.js"></script>
//   <script>
//     let config = { opacity: 50 }
//
//     let player = new cvweb.PLAYER({ scene: 'scene.cv' })
//     player.add(config, 'opacity', 'basicShape#1.opacity')
//     player.show()
//
//     // Any of these can drive `config.opacity` — cvweb doesn't care which:
//
//     // 1. A native HTML control
//     document.querySelector('#opacitySlider').addEventListener('input', (e) => {
//       config.opacity = Number(e.target.value)
//     })
//
//     // 2. dat.gui — cvweb has no special-case code for this at all;
//     //    dat.gui is just editing the same plain object.
//     const gui = new dat.GUI()
//     gui.add(config, 'opacity', 0, 100)
//
//     // 3. p5.js
//     function draw() {
//       config.opacity = 50 + 50 * Math.sin(frameCount * 0.05)
//     }
//   </script>
//
// Vector and colour attributes are addressed with a trailing component name:
//
//   player.add(config, 'x', 'basicShape#1.position.x')
//   player.add(config, 'red', 'basicShape#1.fillColor.r')
//
// cvweb reads the current whole value from Cavalry, replaces just that
// component, and writes the whole value back — you don't need to supply
// every component at once.

;(function (global) {
	'use strict'

	// Captured synchronously while this classic <script> tag is executing,
	// so relative paths (./wasm-lib/...) resolve next to *this* file rather
	// than the page that included it. This does not work if the tag has the
	// `async` attribute — use a plain or `defer` <script> tag.
	const SCRIPT_URL = document.currentScript ? document.currentScript.src : location.href

	// Trailing path segments recognised as vector/colour components rather
	// than part of the attribute's own name.
	const COMPONENT_NAMES = new Set(['x', 'y', 'z', 'r', 'g', 'b', 'a'])
	const ARRAY_COMPONENT_INDEX = { x: 0, y: 1, z: 2 }

	const api = (global.cvweb = global.cvweb || {})

	// Cavalry's WASM runtime logs at [debug] level while parsing a scene —
	// e.g. a burst of "Cannot add attribute 'maskApplyMode'" when the .cv was
	// saved by a newer Cavalry than this player build. Harmless but noisy, so
	// it is hidden by default. Set `cvweb.debugLogging = true` before show()
	// to see it. Warnings and errors are never filtered.
	api.debugLogging = api.debugLogging ?? false
	const DEBUG_LINE = /\[debug\]/

	let modulePromise = null
	function loadModule() {
		if (!modulePromise) {
			modulePromise = (async () => {
				const wasm = await import(new URL('./wasm-lib/CavalryWasm.js', SCRIPT_URL).href)
				return wasm.default({
					locateFile: (path) => new URL(`./wasm-lib/${path}`, SCRIPT_URL).href,
					print: (text) => {
						if (!api.debugLogging && DEBUG_LINE.test(text)) return
						console.log(text)
					},
					printErr: (text) => console.error(text),
				})
			})()
		}
		return modulePromise
	}

	// Splits "layerId.attrId" or "layerId.attrId.component" into parts.
	// Attribute ids may themselves contain dots (e.g. "material.materialColor"),
	// so only the trailing segment is ever treated as a component, and only
	// when it matches a recognised component name.
	function parseAttrPath(attrPath) {
		const segments = attrPath.split('.')
		if (segments.length < 2) {
			throw new Error(
				`cvweb: invalid attribute path "${attrPath}" — expected "layerId.attribute" ` +
				`or "layerId.attribute.component"`,
			)
		}
		const [layerId, ...rest] = segments
		const last = rest[rest.length - 1]
		if (rest.length > 1 && COMPONENT_NAMES.has(last)) {
			return { layerId, attrId: rest.slice(0, -1).join('.'), component: last }
		}
		return { layerId, attrId: rest.join('.'), component: null }
	}

	function vectorToArray(vector) {
		if (typeof vector?.size !== 'function') return []
		return new Array(vector.size()).fill(0).map((_, index) => vector.get(index))
	}

	class Player {
		#module = null
		#surface = null
		#container = null
		#syncFrameId = null
		#playbackFrameId = null
		#appliedSize = null
		#pendingResizeId = null
		#hasResized = false
		#bindings = []
		#options = {}
		player = null // the raw Cavalry player instance, once a scene has loaded
		canvas = null

		constructor(options = {}) {
			this.#options.autoplay = options.autoplay ?? true
			this.#options.scene = options.scene ?? null
			this.#options.assetsPath = options.assetsPath ?? ''
		}

		/**
		 * Bind `object[property]` to a Cavalry attribute. One-way: changes to
		 * the property (from anything — dat.gui, an <input>, a p5 draw loop)
		 * get pushed into the scene; Cavalry's own animation on that
		 * attribute is not reflected back into `object`.
		 *
		 * Returns a handle with `.remove()` to undo the binding later.
		 */
		add(object, property, attrPath) {
			const { layerId, attrId, component } = parseAttrPath(attrPath)
			const binding = { object, property, layerId, attrId, component, lastValue: object[property] }
			this.#bindings.push(binding)
			if (this.player) {
				this.#applyBinding(binding) // scene already loaded — push the current value now
			}
			return {
				remove: () => {
					const index = this.#bindings.indexOf(binding)
					if (index !== -1) this.#bindings.splice(index, 1)
				},
			}
		}

		/** Look up an attribute's constraints, e.g. to size a native <input min max step>. */
		getDefinition(attrPath) {
			if (!this.player) return null
			const { layerId, attrId } = parseAttrPath(attrPath)
			return this.player.getAttributeDefinition(layerId, attrId)
		}

		#applyBinding(binding) {
			if (!this.player) return
			const value = binding.object[binding.property]
			try {
				if (binding.component) {
					this.#writeComponent(binding.layerId, binding.attrId, binding.component, value)
				} else {
					this.player.setAttribute(binding.layerId, binding.attrId, value)
				}
			} catch (error) {
				const path = `${binding.layerId}.${binding.attrId}${binding.component ? '.' + binding.component : ''}`
				console.error(`cvweb: failed to set "${path}"`, error)
			}
		}

		#writeComponent(layerId, attrId, component, value) {
			const current = this.player.getAttribute(layerId, attrId)
			if (Array.isArray(current)) {
				const index = ARRAY_COMPONENT_INDEX[component]
				if (index === undefined || index >= current.length) {
					console.warn(`cvweb: "${component}" is not a valid component of ${layerId}.${attrId}`)
					return
				}
				const next = current.slice()
				next[index] = value
				this.player.setAttribute(layerId, attrId, next)
			} else if (current && typeof current === 'object') {
				this.player.setAttribute(layerId, attrId, { ...current, [component]: value })
			} else {
				console.warn(`cvweb: ${layerId}.${attrId} has no components — can't set "${component}"`)
			}
		}

		#startSyncLoop() {
			const tick = () => {
				if (this.player) {
					let changed = false
					for (const binding of this.#bindings) {
						const value = binding.object[binding.property]
						if (value !== binding.lastValue) {
							binding.lastValue = value
							this.#applyBinding(binding)
							changed = true
						}
					}
					if (changed && !this.player.isPlaying()) {
						this.render()
					}
				}
				this.#syncFrameId = requestAnimationFrame(tick)
			}
			this.#syncFrameId = requestAnimationFrame(tick)
		}

		// -------------------------------------------------------------
		// Mounting + scene loading
		// -------------------------------------------------------------

		async show(target) {
			try {
				this.#module = await loadModule()

				const mountPoint = typeof target === 'string' ? document.querySelector(target) : target ?? document.body

				const container = document.createElement('div')
				container.className = 'cv-container'
				container.style.position = 'relative'
				const canvas = document.createElement('canvas')
				// NOTE: fixed id, matching the Cavalry Web Player demos this is
				// based on — one active player per page is assumed.
				canvas.id = 'canvas'
				container.appendChild(canvas)
				mountPoint.appendChild(container)

				this.#container = container
				this.canvas = canvas
				this.#module.specialHTMLTargets['#canvas'] = canvas // lets WASM find the canvas in shadow DOM
				canvas.addEventListener('webglcontextlost', () => this.#showError('WebGL context lost'), false)

				window.addEventListener('resize', () => this.resize())
				this.#startSyncLoop()

				if (this.#options.scene) {
					await this.loadSceneFromURL(this.#options.scene, this.#options.assetsPath)
				}
			} catch (error) {
				console.error(error)
				this.#showError(error.message)
			}
			return this
		}

		async loadSceneFromURL(url, assetsPath = '') {
			try {
				const response = await fetch(url)
				if (!response.ok) throw new Error(`Failed to fetch scene: ${response.statusText}`)
				const contents = await response.arrayBuffer()
				const filename = url.split('/').pop()
				await this.loadScene(new Uint8Array(contents), filename, assetsPath)
			} catch (error) {
				console.error(error)
				this.#showError(error.message)
			}
		}

		async loadScene(contents, filename = '', assetsPath = '') {
			try {
				if (this.player) this.stop()
				this.#module.FS.writeFile(filename, contents)
				this.player = this.#module.Cavalry.MakeWithPath(filename)
				if (this.#module.pendingAssets?.length) {
					await Promise.all(
						this.#module.pendingAssets.map((asset) => this.#loadPendingAsset(asset, assetsPath)),
					)
				}
				// Push every binding's current config value into the freshly
				// loaded scene, not just future changes.
				for (const binding of this.#bindings) {
					binding.lastValue = binding.object[binding.property]
					this.#applyBinding(binding)
				}
				this.resize()
				// Autoplay unless explicitly disabled via `options.autoplay = false`.
				if (this.#options.autoplay) {
					this.play()
				}
			} catch (error) {
				console.error(error)
				this.#showError(error.message)
			}
		}

		async #loadPendingAsset(data, dir) {
			const response = await fetch(`${dir}/${data.filename}`)
			if (!response.ok) throw new Error(`Failed to fetch asset: ${response.statusText}`)
			const asset = await response.arrayBuffer()
			this.#module.FS.writeFile(data.filename, new Uint8Array(asset))
			await this.loadAsset(data)
		}

		async loadAsset(data) {
			const { assetId, filename, type } = data
			switch (type) {
				case 'image':
					this.player.replaceImageAsset(filename, assetId)
					break
				case 'font':
					this.#module.loadFont(filename, assetId)
					this.player.replaceFontAsset(filename, assetId)
					break
				case 'csv':
					this.player.replaceCSVAsset(filename, assetId)
					break
				case 'svg':
					this.player.replaceSVGAsset(filename, assetId)
					break
				case 'excel':
					this.player.replaceExcelAsset(filename, assetId)
					break
				case 'googlesheet':
					this.player.replaceGoogleSheet(filename, assetId)
					break
				default:
					console.warn(`cvweb: unexpected asset type "${type}" for ${assetId} (${filename})`)
			}
		}

		readFile(file) {
			return new Promise((resolve, reject) => {
				const reader = new FileReader()
				reader.onload = ({ target }) => {
					try {
						resolve({ contents: new Uint8Array(target.result), filename: file.name })
					} catch (error) {
						reject(error)
					}
				}
				reader.onerror = () => reject(new Error('Failed to read file'))
				reader.readAsArrayBuffer(file)
			})
		}

		// Convenience passthrough — useful if a scene has a custom font demo
		// and you want to build your own font/style pickers.
		queryFonts() {
			return this.player ? vectorToArray(this.player.queryFonts()) : []
		}
		getFontStyles(family) {
			return this.player ? vectorToArray(this.player.getFontStyles(family)) : []
		}

		// -------------------------------------------------------------
		// Canvas / render loop
		// -------------------------------------------------------------

		// Called from loadScene() and from the window 'resize' listener. Every
		// call used to build a fresh WebGL surface on the same canvas, which
		// invalidates the previous surface's shader program — that is what
		// floods the console with "drawElements: no valid shader program in
		// use" from the playback loop. So: run the first one synchronously
		// (loadScene needs a surface before play() starts ticking), coalesce
		// bursts into a single frame, and skip when nothing actually changed.
		resize() {
			if (!this.#hasResized) {
				this.#hasResized = true
				this.#applyResize()
				return
			}
			if (this.#pendingResizeId !== null) cancelAnimationFrame(this.#pendingResizeId)
			this.#pendingResizeId = requestAnimationFrame(() => {
				this.#pendingResizeId = null
				this.#applyResize()
			})
		}

		#releaseSurface() {
			const surface = this.#surface
			this.#surface = null
			if (!surface) return
			try {
				if (typeof surface.delete === 'function') surface.delete()
				else if (typeof surface.dispose === 'function') surface.dispose()
				else console.warn('cvweb: no delete()/dispose() on the WebGL surface — it will leak')
			} catch (error) {
				console.warn('cvweb: failed to release the previous WebGL surface', error)
			}
		}

		#applyResize() {
			if (!this.player) return
			const parent = this.canvas.parentElement
			if (!parent) return

			// If the container box has not moved, the canvas and its surface are
			// already correct and must be left alone: assigning to canvas.width
			// resets the drawing buffer and invalidates the current surface.
			const box = `${parent.offsetWidth}x${parent.offsetHeight}`
			if (box === this.#appliedSize && this.#surface) return

			// Never swap the surface out from under an in-flight frame
			const wasPlaying = this.player.isPlaying()
			if (wasPlaying) this.stop()

			// Release the old surface *before* building its replacement. A Skia
			// surface owns GL resources (its shader program among them), and
			// orphaning one on a canvas that then gets a second surface is what
			// produces "drawElements: no valid shader program in use". These are
			// embind objects, so delete() is the teardown; feature-detected in
			// case a future CavalryWasm build names it differently.
			this.#releaseSurface()

			const scene = this.player.getSceneResolution()
			this.canvas.width = 0
			this.canvas.height = 0
			const scale = Math.min(parent.offsetWidth / scene.width, parent.offsetHeight / scene.height)
			this.canvas.width = scene.width * scale
			this.canvas.height = scene.height * scale

			this.#surface = this.#module.makeWebGLSurfaceFromElement(this.canvas, this.canvas.width, this.canvas.height)
			if (wasPlaying) this.play()
			else this.render()

			this.#appliedSize = `${parent.offsetWidth}x${parent.offsetHeight}`
		}

		#showError(message) {
			if (!this.#container) return
			const div = document.createElement('div')
			div.className = 'cv-error'
			div.textContent = message
				? `Error "${message}". See the console for details.`
				: 'Something went wrong. See the console for details.'
			this.#container.prepend(div)
		}

		render() {
			if (!this.player) return
			this.player.render(this.#surface)
		}

		// -------------------------------------------------------------
		// Playback — no built-in buttons; wire these to your own HTML
		// -------------------------------------------------------------

		#runPlaybackLoop() {
			const tick = (timestamp) => {
				if (!this.player || !this.player.isPlaying()) return
				this.player.tick(this.#surface, timestamp)
				this.#playbackFrameId = requestAnimationFrame(tick)
			}
			this.#playbackFrameId = requestAnimationFrame(tick)
		}

		play() {
			if (!this.player) return
			this.player.play()
			this.#runPlaybackLoop()
		}

		stop() {
			if (!this.player) return
			this.player.stop()
			if (this.#playbackFrameId !== null) {
				cancelAnimationFrame(this.#playbackFrameId)
				this.#playbackFrameId = null
			}
		}

		togglePlayback() {
			if (!this.player) return
			this.player.isPlaying() ? this.stop() : this.play()
		}

		restart() {
			if (!this.player) return
			const wasPlaying = this.player.isPlaying()
			this.stop()
			this.player.setFrame(this.player.getStartFrame())
			wasPlaying ? this.play() : this.render()
		}

		prev() {
			if (!this.player) return
			if (this.player.isPlaying()) this.stop()
			this.player.setFrame(this.player.getFrame() - 1)
			this.render()
		}

		next() {
			if (!this.player) return
			if (this.player.isPlaying()) this.stop()
			this.player.setFrame(this.player.getFrame() + 1)
			this.render()
		}

		setFrame(frame) {
			if (!this.player) return
			const wasPlaying = this.player.isPlaying()
			if (wasPlaying) this.stop()
			this.player.setFrame(frame)
			this.render()
			if (wasPlaying) this.play()
		}

		getFrame() {
			return this.player ? this.player.getFrame() : 0
		}

		destroy() {
			this.stop()
			if (this.#syncFrameId !== null) cancelAnimationFrame(this.#syncFrameId)
			if (this.#pendingResizeId !== null) cancelAnimationFrame(this.#pendingResizeId)
			this.#releaseSurface()
			this.#container?.remove()
		}
	}

	api.PLAYER = Player
})(window)