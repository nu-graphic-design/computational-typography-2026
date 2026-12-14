# Media Starter

Drop images and videos into `raw/`, ask Claude Code to process them, and get web-ready files in `media/` plus a page (`index.html`) that shows them all.

```
media-starter/
├── raw/                 ← put your original images and videos here
├── media/               ← web-ready copies appear here
├── template.html        ← page template (edit the look freely; keep the <main> element)
├── index.html           ← generated page (created after the first run)
├── requirements.txt     ← Python packages
└── .claude/skills/process-media/
    ├── SKILL.md         ← tells Claude Code how to run the job
    └── scripts/process_media.py
```

## One-time setup

1. **Install Python 3.8+** from https://www.python.org/downloads/
   - Windows: tick **"Add python.exe to PATH"** in the installer.
2. **Open this folder in VS Code** (File → Open Folder…) and install the recommended extensions when prompted (Python and Claude Code).
3. **Install the Python packages** in the VS Code terminal:
   - macOS: `python3 -m pip install -r requirements.txt`
   - Windows: `py -m pip install -r requirements.txt`

   You can skip this step – the skill checks for missing packages and tells you what to install.

No separate ffmpeg install is needed: the `imageio-ffmpeg` package includes it.

## Using it

1. Copy images and videos into `raw/`.
2. In Claude Code, type `/process-media` or just ask *"process my media"*.
3. Open `index.html` in a browser.

### What happens

**Images**
- Wider than 1400px → resized to 1400px wide (proportions kept).
- Taller than 1000px (after resizing) → split into 500px-tall strips: `photo_01.jpg`, `photo_02.jpg`, … The page stacks them with no gaps, so they look like one image.
- Compressed into `media/`. JPEG, PNG and WebP keep their format; other formats become JPEG (or PNG when transparent). Location/camera metadata is removed.

**Videos**
- Re-encoded to web-friendly MP4 (H.264 + AAC, starts playing before fully downloaded).
- Wider than 1400px → scaled to 1400px.

**Page**
- `template.html` is copied to `index.html`, and the `<main>` element is filled with an `<img>` or `<video>` tag for each file in `media/`, in name order (`img2` before `img10`, as in Finder and File Explorer). Videos play automatically, muted and looping, with no controls (browsers only allow autoplay for muted video).

Your originals in `raw/` are never changed.

## Running without Claude

```
python3 .claude/skills/process-media/scripts/process_media.py           # macOS
py .claude/skills/process-media/scripts/process_media.py                # Windows
```

Options: `--check`, `--clean`, `--images-only`, `--videos-only`, `--html-only`, `--no-html`, `--quality 70`, `--crf 28`, `--best`, `--force`, `--output page.html`. Run with `--help` for details.

Sizes and quality defaults are constants at the top of `process_media.py`.

## iPhone photos (.heic)

Install the optional reader: `python3 -m pip install pillow-heif` (Windows: `py -m pip install pillow-heif`).
