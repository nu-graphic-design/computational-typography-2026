/*!
 * vision.ui.js 1.0.0
 *
 * Binds camera-based hand and smile detection to object properties using
 * the same pattern as dat.gui and the other .ui libraries:
 *
 *   const cam = new vision.UI();
 *   cam.add(config, 'px', 'x');                 // hand left/right  0..100
 *   cam.add(config, 'py', 'y');                 // hand up/down     0..100 (0 = top)
 *   cam.add(config, 'grab', 'pinch');           // thumb + index together = 100
 *   cam.add(config, 'grin', 'smile');           // big smile = 100
 *   cam.add(config, 'on', 'hand');              // 100 while a hand is in view
 *   cam.add(config, 'fx', 'x', -400, 400)       // optional remap, like dat.gui min/max
 *     .smooth(0.8)
 *     .onChange(v => console.log(v));
 *
 *   startButton.onclick = () => cam.start();    // the camera needs a click or tap
 *
 * Channels (every value runs from 0 to 100 unless min and max are given)
 *   Hand
 *   'x', 'y'    Position of the hand in the camera view. As in pointer.ui,
 *               the origin is the upper-left. The edges of the camera view
 *               are hard to reach with a whole hand, so by default the
 *               middle 70% of the view covers the full 0..100.
 *   'hand'      max while a hand is in view, min when there is none.
 *   'pinch'     How close the thumb and index fingertips are: max when they
 *               touch, min when they are apart.
 *   'open'      Fist = min, flat open hand = max.
 *   'fingers'   How many fingers are held up, 0 to 5, spread across min..max
 *               (0, 20, 40, 60, 80, 100 by default).
 *   Face
 *   'smile'     No smile = min, a big smile = max.
 *   'mouth'     Mouth closed = min, wide open = max.
 *   'face'      max while a face is in view, min when there is none.
 *
 * Controllers also have
 *   .range(lo, hi)   The part of the raw 0..1 reading that maps to min..max.
 *                    Use the test page to see raw readings and calibrate,
 *                    e.g. .range(0, 0.5) for a smile channel that should
 *                    reach 100 with a smaller smile.
 *   .smooth(n)       0 = jumpy and instant, 0.9 = slow and steady.
 *   .invert()        Swap the direction.
 *   .step(n)         Round the value to steps of n.
 *
 * Detection runs on this computer with Google's MediaPipe models. The models
 * download the first time start() is called (a few MB). The camera only works
 * on https:// pages or http://localhost, and the browser asks permission first.
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) {
		module.exports = factory();
	} else {
		root.vision = factory();
	}
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	const MP_VERSION = '0.10.14';
	const MP_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + MP_VERSION;
	const MODELS = 'https://storage.googleapis.com/mediapipe-models/';

	const DEFAULTS = {
		hands: true,          // load hand tracking
		face: true,           // load face tracking (smile, mouth)
		numHands: 1,          // hands to look for; the channels follow one of them
		hand: 'any',          // which hand drives the channels: 'any', 'left' or 'right'
		point: 'palm',        // what 'x' and 'y' follow: 'palm' or 'index' (fingertip)
		mirror: true,         // selfie view: moving your hand right moves x up
		smoothing: 0.5,       // default for .smooth(): 0 = instant, 0.9 = slow
		lostDelay: 250,       // ms without a hand or face before it counts as gone
		whenLost: 'hold',     // what x, y, smile... do when tracking is lost:
		                      // 'hold' keeps the last value, 'min' drops to min,
		                      // 'reset' returns to the value it had when added
		width: 640,           // camera size to ask for
		height: 480,
		facingMode: 'user',   // 'user' = front camera, 'environment' = back camera
		video: null,          // use your own <video> element instead of a hidden one
		delegate: 'GPU',      // 'GPU' or 'CPU'; falls back to CPU if GPU fails
		moduleUrl: MP_CDN + '/vision_bundle.mjs',
		wasmUrl: MP_CDN + '/wasm',
		handModel: MODELS + 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
		faceModel: MODELS + 'face_landmarker/face_landmarker/float16/1/face_landmarker.task',
		debug: false          // log loading, found/lost and raw readings to the console
	};

	// kind: which model feeds the channel. range: default .range() of the raw 0..1 reading.
	const CHANNELS = {
		x:       { kind: 'hand', type: 'value', range: [0.15, 0.85] },
		y:       { kind: 'hand', type: 'value', range: [0.15, 0.85] },
		pinch:   { kind: 'hand', type: 'value', range: [0, 1] },
		open:    { kind: 'hand', type: 'value', range: [0, 1] },
		fingers: { kind: 'hand', type: 'value', range: [0, 1], smooth: 0 },
		hand:    { kind: 'hand', type: 'presence' },
		smile:   { kind: 'face', type: 'value', range: [0.05, 0.75] },
		mouth:   { kind: 'face', type: 'value', range: [0.02, 0.6] },
		face:    { kind: 'face', type: 'presence' }
	};

	// Landmark numbers, for drawing. See the MediaPipe hand and face landmark maps.
	const HAND_CONNECTIONS = [
		[0, 1], [1, 2], [2, 3], [3, 4],
		[0, 5], [5, 6], [6, 7], [7, 8],
		[5, 9], [9, 10], [10, 11], [11, 12],
		[9, 13], [13, 14], [14, 15], [15, 16],
		[13, 17], [17, 18], [18, 19], [19, 20], [0, 17]
	];
	const PALM = [0, 5, 9, 13, 17];
	const TIPS = [4, 8, 12, 16, 20];
	const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291,
		409, 270, 269, 267, 0, 37, 39, 40, 185];
	const MOUTH_CORNERS = [61, 291];
	const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
		397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132,
		93, 234, 127, 162, 21, 54, 103, 67, 109];

	const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
	const tidy = n => Math.round(n * 100) / 100; // 2 decimal places

	function parseChannel(channel) {
		const c = String(channel).trim().toLowerCase();
		return CHANNELS[c] ? c : null;
	}

	/* ------------------------------------------------------------------ */
	/* Measurements: landmarks in, 0..1 readings out                       */
	/* ------------------------------------------------------------------ */

	// Landmarks are 0..1 across the width and 0..1 down the height. Multiplying
	// x by the aspect ratio makes distances the same in both directions.
	function dist(a, b, aspect) {
		return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
	}

	function average(lm, ids) {
		let x = 0, y = 0;
		for (const i of ids) { x += lm[i].x; y += lm[i].y; }
		return { x: x / ids.length, y: y / ids.length };
	}

	/** Which fingers are held up: [thumb, index, middle, ring, pinky]. */
	function extendedFingers(lm, aspect) {
		const wrist = lm[0];
		const up = [];
		// Thumb: its tip is further from the pinky knuckle than its middle joint.
		up.push(dist(lm[4], lm[17], aspect) > dist(lm[3], lm[17], aspect) * 1.1);
		// Other fingers: the tip is further from the wrist than the middle joint.
		for (const [tip, pip] of [[8, 6], [12, 10], [16, 14], [20, 18]]) {
			up.push(dist(lm[tip], wrist, aspect) > dist(lm[pip], wrist, aspect) * 1.1);
		}
		return up;
	}

	/**
	 * Turn one hand's landmarks into raw readings, all 0..1. Hand size (wrist
	 * to the base of the middle finger) is the ruler, so pinch and open read
	 * the same whether the hand is near the camera or far away.
	 */
	function measureHand(lm, aspect, point) {
		const size = Math.max(dist(lm[0], lm[9], aspect), 1e-6);
		const p = point === 'index' ? lm[8] : average(lm, PALM);

		const gap = dist(lm[4], lm[8], aspect) / size;           // ~0.1 touching, ~1 apart
		const pinch = clamp(1 - (gap - 0.15) / 0.7, 0, 1);

		let reach = 0;                                            // ~1 fist, ~1.7 open
		for (const t of [8, 12, 16, 20]) reach += dist(lm[t], lm[0], aspect) / size;
		const open = clamp((reach / 4 - 1) / 0.7, 0, 1);

		const fingersUp = extendedFingers(lm, aspect);
		const count = fingersUp.filter(Boolean).length;

		return {
			readings: { x: p.x, y: p.y, pinch, open, fingers: count / 5 },
			detail: { size, gap, reach: reach / 4, fingersUp, count, point: p }
		};
	}

	function blendshapeMap(result) {
		const out = {};
		const list = result && result.faceBlendshapes && result.faceBlendshapes[0];
		if (list && list.categories) {
			for (const c of list.categories) out[c.categoryName] = c.score;
		}
		return out;
	}

	/* ------------------------------------------------------------------ */
	/* Controllers                                                         */
	/* ------------------------------------------------------------------ */

	class Controller {
		constructor(owner, object, property, channel, min, max) {
			this.owner = owner;
			this.object = object;
			this.property = property;
			this.channel = channel;
			this.kind = CHANNELS[channel].kind;
			this._min = min;
			this._max = max;
			this._initialValue = object[property];
			this._invert = false;
			this._onChange = null;
			this._onFinishChange = null;
		}

		/** Set the value for "none" (left, top, no smile, no hand). */
		min(value) {
			this._min = value;
			this._refresh();
			return this;
		}

		/** Set the value for "full" (right, bottom, big smile, hand in view). */
		max(value) {
			this._max = value;
			this._refresh();
			return this;
		}

		/** Swap the direction, e.g. so raising your hand counts up. */
		invert(on = true) {
			this._invert = on;
			this._refresh();
			return this;
		}

		/** Called every time the bound value changes. */
		onChange(fn) {
			this._onChange = fn;
			return this;
		}

		/** Called when tracking is lost (the hand or face leaves the view). */
		onFinishChange(fn) {
			this._onFinishChange = fn;
			return this;
		}

		/** The latest raw reading for this channel (0..1), or null when not tracked. */
		get raw() {
			return this.owner.raw[this.channel];
		}

		getValue() {
			return this.object[this.property];
		}

		setValue(value) {
			this._set(value);
			return this;
		}

		/** Return the property to the value it had when it was added. */
		reset() {
			this._set(this._initialValue);
			return this;
		}

		_set(value) {
			if (this.object[this.property] === value) return;
			this.object[this.property] = value;
			if (this._onChange) this._onChange.call(this, value);
			this.owner._emit('_onChange', this, value);
		}

		_finish() {
			const value = this.getValue();
			if (this._onFinishChange) this._onFinishChange.call(this, value);
			this.owner._emit('_onFinishChange', this, value);
		}
	}

	/** x, y, pinch, open, fingers, smile, mouth: a raw 0..1 reading mapped to min..max. */
	class ValueController extends Controller {
		constructor(owner, object, property, channel, min, max) {
			super(owner, object, property, channel, min, max);
			const info = CHANNELS[channel];
			this._range = info.range.slice();
			this._smooth = info.smooth !== undefined ? info.smooth : null; // null = UI default
			this._step = 0;
			this._t = null; // smoothed position between min (0) and max (1)

			// Start from the property's current value, as dat.gui does.
			const start = Number(object[property]);
			const lo = Math.min(min, max), hi = Math.max(min, max);
			this._set(Number.isFinite(start) ? clamp(start, lo, hi) : min);
		}

		/** The part of the raw 0..1 reading that covers min..max. */
		range(lo, hi) {
			this._range = [lo, hi];
			return this;
		}

		/** The current range as [lo, hi]. */
		getRange() {
			return this._range.slice();
		}

		/** 0 = instant, 0.9 = slow and steady. */
		smooth(amount) {
			this._smooth = clamp(Number(amount) || 0, 0, 0.99);
			return this;
		}

		/** Round the value to steps of this size (0 = no rounding). */
		step(amount) {
			this._step = Math.abs(amount);
			this._refresh();
			return this;
		}

		/** Where the latest reading sits in the range, 0..1, after invert. Before smoothing. */
		get target() {
			const raw = this.raw;
			return raw === null || raw === undefined ? null : this._map(raw);
		}

		_map(raw) {
			const [lo, hi] = this._range;
			let t = hi === lo ? (raw >= hi ? 1 : 0) : (raw - lo) / (hi - lo);
			t = clamp(t, 0, 1);
			return this._invert ? 1 - t : t;
		}

		_update(raw, dt) {
			const t = this._map(raw);
			const s = this._smooth !== null ? this._smooth : this.owner.options.smoothing;
			if (this._t === null || s <= 0) {
				this._t = t;
			} else {
				// Frame-rate independent easing: the same feel at 15 or 60 fps.
				const a = 1 - Math.pow(s, Math.max(dt, 1) / 16.67);
				this._t += (t - this._t) * a;
			}
			this._apply();
		}

		_apply() {
			let v = this._min + this._t * (this._max - this._min);
			if (this._step) v = this._min + Math.round((v - this._min) / this._step) * this._step;
			this._set(tidy(v));
		}

		_lost() {
			this._t = null;
			const mode = this.owner.options.whenLost;
			if (mode === 'min') this._set(this._min);
			else if (mode === 'reset') this._set(this._initialValue);
			this._finish();
		}

		_refresh() {
			if (this._t !== null) this._apply();
		}
	}

	/** hand, face: max while it is in view, min when it is not. */
	class PresenceController extends Controller {
		constructor(owner, object, property, channel, min, max) {
			super(owner, object, property, channel, min, max);
			this._refresh();
		}

		_refresh() {
			const on = this.owner.present[this.kind] !== this._invert;
			this._set(on ? this._max : this._min);
		}

		_update() {
			this._refresh();
		}

		_lost() {
			this._refresh();
			this._finish();
		}
	}

	/* ------------------------------------------------------------------ */
	/* UI                                                                  */
	/* ------------------------------------------------------------------ */

	class UI {
		constructor(options = {}) {
			this.options = Object.assign({}, DEFAULTS, options);
			this.controllers = [];
			this.__controllers = this.controllers; // dat.gui name

			this.running = false;  // camera on and models loaded
			this.loading = false;  // start() is in progress
			this.error = null;     // the last error, if start() failed
			this.video = null;     // the <video> element the camera plays into

			// What the models found in the latest frame. Landmark x and y run
			// 0..1 across the view; x is already flipped when mirror is on.
			this.hands = [];       // [{ landmarks, handedness, score, chosen }]
			this.face = null;      // { landmarks, blendshapes } or null
			this.detail = null;    // in-between measurements of the chosen hand, for drawing

			this.raw = {};         // channel -> raw 0..1 reading, or null when not tracked
			for (const c in CHANNELS) this.raw[c] = null;
			this.present = { hand: false, face: false };

			this.stats = { fps: 0, handMs: 0, faceMs: 0, width: 0, height: 0, delegate: null };

			this._onChange = null;
			this._onFinishChange = null;
			this._onStart = null;
			this._onError = null;
			this._onFound = null;
			this._onLost = null;
			this._onFrame = null;

			this._handTask = null;
			this._faceTask = null;
			this._stream = null;
			this._ownVideo = false;
			this._raf = 0;
			this._lastVideoTime = -1;
			this._lastStamp = 0;
			this._lastProcess = null;
			this._lastSeen = { hand: -Infinity, face: -Infinity };
			this._fpsCount = 0;
			this._fpsSince = 0;
			this._lastLog = 0;
			this._tick = this._tick.bind(this);
		}

		/* dat.gui-style API */

		/**
		 * Bind object[property] to a channel: 'x', 'y', 'hand', 'pinch',
		 * 'open', 'fingers', 'smile', 'mouth' or 'face'. Returns a controller
		 * with min, max, range, smooth, invert, step, onChange and onFinishChange.
		 */
		add(object, property, channel, min = 0, max = 100) {
			const ch = parseChannel(channel);
			if (!ch) {
				throw new Error('vision.ui: unknown channel "' + channel + '". Use one of: ' +
					Object.keys(CHANNELS).map(c => "'" + c + "'").join(', ') + '.');
			}
			if (!(property in object)) {
				console.warn('vision.ui: "' + property + '" is not a property of the object yet; it will be created.');
			}
			const kind = CHANNELS[ch].kind;
			if (kind === 'hand' && !this.options.hands) {
				console.warn('vision.ui: channel "' + ch + '" needs hand tracking, but the hands option is off.');
			}
			if (kind === 'face' && !this.options.face) {
				console.warn('vision.ui: channel "' + ch + '" needs face tracking, but the face option is off.');
			}
			const c = CHANNELS[ch].type === 'presence'
				? new PresenceController(this, object, property, ch, min, max)
				: new ValueController(this, object, property, ch, min, max);
			this.controllers.push(c);
			return c;
		}

		remove(controller) {
			const i = this.controllers.indexOf(controller);
			if (i > -1) this.controllers.splice(i, 1);
			return this;
		}

		/** Called for any controller: fn({ object, property, value, controller }) */
		onChange(fn) { this._onChange = fn; return this; }
		onFinishChange(fn) { this._onFinishChange = fn; return this; }

		/** fn() once the camera is on and the models are loaded. */
		onStart(fn) { this._onStart = fn; return this; }
		/** fn(error) when the camera or models can't start. error.message is readable. */
		onError(fn) { this._onError = fn; return this; }
		/** fn('hand' or 'face') when one comes into view, or leaves it. */
		onFound(fn) { this._onFound = fn; return this; }
		onLost(fn) { this._onLost = fn; return this; }
		/** fn(ui) after every processed camera frame, for drawing. */
		onFrame(fn) { this._onFrame = fn; return this; }

		/** Return every bound value to the one it had when it was added. */
		reset() {
			this.controllers.forEach(c => c.reset());
			return this;
		}

		/** True while a 'hand' or 'face' is in view. */
		isPresent(kind) {
			return !!this.present[kind];
		}

		/**
		 * Turn on the camera and load the models. Call it from a click or tap.
		 * Returns a promise; errors also go to onError.
		 */
		start() {
			if (this.running) return Promise.resolve(this);
			if (!this._starting) {
				this._starting = this._start().finally(() => { this._starting = null; });
			}
			return this._starting;
		}

		/** Turn the camera off. start() turns it back on without reloading the models. */
		stop() {
			cancelAnimationFrame(this._raf);
			if (this._stream) this._stream.getTracks().forEach(t => t.stop());
			this._stream = null;
			if (this.video) this.video.srcObject = null;
			this.running = false;
			this._markLost('hand', true);
			this._markLost('face', true);
			return this;
		}

		destroy() {
			this.stop();
			if (this._handTask) this._handTask.close();
			if (this._faceTask) this._faceTask.close();
			this._handTask = this._faceTask = null;
			if (this._ownVideo && this.video) this.video.remove();
			this.video = null;
			this.controllers.length = 0;
		}

		/* internals */

		_emit(name, controller, value) {
			const fn = this[name];
			if (fn) fn({ object: controller.object, property: controller.property, value, controller });
		}

		_log(...args) {
			if (this.options.debug) console.log('vision.ui:', ...args);
		}

		async _start() {
			this.loading = true;
			this.error = null;
			try {
				if (typeof window !== 'undefined' && window.isSecureContext === false) {
					throw new Error('The camera only works on https:// pages or http://localhost. ' +
						'Run a local server (for example VS Code Live Server) instead of opening the file directly.');
				}
				if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
					throw new Error('This browser has no camera access. Try a current Chrome, Edge, Firefox or Safari.');
				}
				// Ask for the camera first, while the click that called start() still counts.
				await this._openCamera();
				await this._loadModels();
				this.running = true;
				this._lastVideoTime = -1;
				this._fpsSince = performance.now();
				this._raf = requestAnimationFrame(this._tick);
				this._log('running', this.stats.width + 'x' + this.stats.height, 'on', this.stats.delegate);
				if (this._onStart) this._onStart();
				return this;
			} catch (err) {
				if (this._stream) this._stream.getTracks().forEach(t => t.stop());
				this._stream = null;
				this.error = err;
				console.error('vision.ui:', err.message);
				if (this._onError) this._onError(err);
				throw err;
			} finally {
				this.loading = false;
			}
		}

		async _openCamera() {
			const o = this.options;
			let video = o.video;
			if (!video) {
				video = this.video || document.createElement('video');
				if (!video.isConnected) {
					// Some browsers pause video that isn't on the page, so keep it on, invisibly.
					video.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
					document.body.appendChild(video);
					this._ownVideo = true;
				}
			}
			video.muted = true;
			video.playsInline = true;
			video.setAttribute('playsinline', '');
			this.video = video;

			let stream;
			try {
				stream = await navigator.mediaDevices.getUserMedia({
					audio: false,
					video: { facingMode: o.facingMode, width: { ideal: o.width }, height: { ideal: o.height } }
				});
			} catch (err) {
				const messages = {
					NotAllowedError: 'Camera permission was blocked. Allow the camera for this page (the icon in the address bar) and try again.',
					NotFoundError: 'No camera was found. Plug one in or check that it is turned on.',
					NotReadableError: 'The camera is being used by another app. Close it (Zoom, Teams, Photo Booth...) and try again.',
					OverconstrainedError: 'The camera can\'t provide the requested size. Try smaller width and height options.'
				};
				throw new Error(messages[err.name] || 'The camera could not start: ' + err.message);
			}
			this._stream = stream;
			video.srcObject = stream;
			await video.play();
			if (!video.videoWidth) {
				await new Promise(resolve => video.addEventListener('loadedmetadata', resolve, { once: true }));
			}
			this.stats.width = video.videoWidth;
			this.stats.height = video.videoHeight;
		}

		async _loadModels() {
			const o = this.options;
			if (this._handTask || this._faceTask) return; // already loaded by an earlier start()
			if (!o.hands && !o.face) throw new Error('Both hands and face are turned off, so there is nothing to detect.');

			let mp, files;
			try {
				this._log('loading MediaPipe from', o.moduleUrl);
				mp = await import(o.moduleUrl);
				files = await mp.FilesetResolver.forVisionTasks(o.wasmUrl);
			} catch (err) {
				throw new Error('The detection library could not load. Check the internet connection. (' + err.message + ')');
			}

			const create = async (Task, model, extra) => {
				const make = delegate => Task.createFromOptions(files, Object.assign({
					baseOptions: { modelAssetPath: model, delegate },
					runningMode: 'VIDEO'
				}, extra));
				try {
					const task = await make(o.delegate);
					this.stats.delegate = o.delegate;
					return task;
				} catch (err) {
					if (o.delegate !== 'GPU') throw err;
					this._log('GPU failed, using CPU:', err.message);
					this.stats.delegate = 'CPU';
					return make('CPU');
				}
			};

			try {
				if (o.hands) {
					this._log('loading hand model');
					this._handTask = await create(mp.HandLandmarker, o.handModel, { numHands: o.numHands });
				}
				if (o.face) {
					this._log('loading face model');
					this._faceTask = await create(mp.FaceLandmarker, o.faceModel, {
						numFaces: 1,
						outputFaceBlendshapes: true
					});
				}
			} catch (err) {
				throw new Error('A detection model could not load. (' + err.message + ')');
			}
		}

		_tick(now) {
			this._raf = requestAnimationFrame(this._tick);
			const v = this.video;
			// Only run the models on a new camera frame, not on every screen refresh.
			if (!v || v.readyState < 2 || v.currentTime === this._lastVideoTime) return;
			this._lastVideoTime = v.currentTime;

			// MediaPipe needs timestamps that always go up.
			const stamp = Math.max(performance.now(), this._lastStamp + 1);
			this._lastStamp = stamp;

			let handResult = null, faceResult = null;
			try {
				if (this._handTask) {
					const t0 = performance.now();
					handResult = this._handTask.detectForVideo(v, stamp);
					this.stats.handMs = performance.now() - t0;
				}
				if (this._faceTask) {
					const t0 = performance.now();
					faceResult = this._faceTask.detectForVideo(v, stamp);
					this.stats.faceMs = performance.now() - t0;
				}
			} catch (err) {
				if (!this._reported) {
					this._reported = true;
					console.error('vision.ui: detection failed:', err);
					if (this._onError) this._onError(err);
				}
				return;
			}
			this._process(handResult, faceResult, stamp, v.videoWidth / v.videoHeight || 4 / 3);
		}

		/**
		 * Turn model results into readings and controller values. Separate
		 * from _tick so it can be tested with made-up results.
		 */
		_process(handResult, faceResult, now, aspect) {
			const o = this.options;
			const dt = this._lastProcess === null ? 16.67 : now - this._lastProcess;
			this._lastProcess = now;

			this._fpsCount++;
			if (now - this._fpsSince >= 1000) {
				this.stats.fps = Math.round(this._fpsCount * 1000 / (now - this._fpsSince));
				this._fpsCount = 0;
				this._fpsSince = now;
			}

			const flip = lm => lm.map(p => ({ x: o.mirror ? 1 - p.x : p.x, y: p.y, z: p.z }));

			/* Hands */
			if (this._handTask || handResult) {
				const labels = (handResult && (handResult.handedness || handResult.handednesses)) || [];
				const found = ((handResult && handResult.landmarks) || []).map((lm, i) => {
					const top = (labels[i] && labels[i][0]) || {};
					// MediaPipe labels assume a mirrored picture. The camera picture
					// isn't mirrored, so its 'Left' is the person's right hand.
					const side = top.categoryName === 'Left' ? 'right' : top.categoryName === 'Right' ? 'left' : null;
					return { landmarks: flip(lm), handedness: side, score: top.score || 0, chosen: false };
				});
				const wanted = o.hand === 'left' || o.hand === 'right' ? o.hand : null;
				const pool = wanted ? found.filter(h => h.handedness === wanted) : found;
				const chosen = pool.sort((a, b) => b.score - a.score)[0] || null;
				this.hands = found;

				if (chosen) {
					chosen.chosen = true;
					const m = measureHand(chosen.landmarks, aspect, o.point);
					this.detail = m.detail;
					Object.assign(this.raw, m.readings);
					this._seen('hand', now, dt);
				} else {
					this.detail = null;
					this._missing('hand', now);
				}
			}

			/* Face */
			if (this._faceTask || faceResult) {
				const lm = faceResult && faceResult.faceLandmarks && faceResult.faceLandmarks[0];
				if (lm) {
					const shapes = blendshapeMap(faceResult);
					this.face = { landmarks: flip(lm), blendshapes: shapes };
					const smile = ((shapes.mouthSmileLeft || 0) + (shapes.mouthSmileRight || 0)) / 2;
					this.raw.smile = smile;
					this.raw.mouth = shapes.jawOpen || 0;
					this._seen('face', now, dt);
				} else {
					this.face = null;
					this._missing('face', now);
				}
			}

			if (o.debug && now - this._lastLog > 1000) {
				this._lastLog = now;
				const r = {};
				for (const k in this.raw) if (this.raw[k] !== null) r[k] = Math.round(this.raw[k] * 100) / 100;
				console.log('vision.ui: raw', r);
			}

			if (this._onFrame) this._onFrame(this);
		}

		_seen(kind, now, dt) {
			this._lastSeen[kind] = now;
			if (!this.present[kind]) {
				this.present[kind] = true;
				this._log(kind, 'found');
				if (this._onFound) this._onFound(kind);
			}
			for (const c of this.controllers.slice()) {
				if (c.kind !== kind) continue;
				if (c instanceof ValueController) c._update(this.raw[c.channel], dt);
				else c._update();
			}
		}

		_missing(kind, now) {
			// A frame or two without a detection is common; wait before giving up.
			if (this.present[kind] && now - this._lastSeen[kind] > this.options.lostDelay) {
				this._markLost(kind);
			}
		}

		_markLost(kind, quiet) {
			if (!this.present[kind]) return;
			this.present[kind] = false;
			for (const c in CHANNELS) if (CHANNELS[c].kind === kind) this.raw[c] = null;
			if (kind === 'hand') { this.hands = []; this.detail = null; }
			else this.face = null;
			for (const c of this.controllers.slice()) if (c.kind === kind) c._lost();
			if (!quiet) this._log(kind, 'lost');
			if (this._onLost) this._onLost(kind);
		}
	}

	return {
		UI,
		DEFAULTS,
		CHANNELS: Object.keys(CHANNELS),
		HAND_CONNECTIONS, PALM, TIPS, LIPS, MOUTH_CORNERS, FACE_OVAL,
		measureHand,
		version: '1.0.0'
	};
});
