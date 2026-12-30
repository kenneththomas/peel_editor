# Peel — Creative Studio

A modern web UI frontend for image generation through OpenRouter, specializing in JSON-style photo generation with drag-and-drop image support.

## Workspace

Create has a prompt panel, image preview and collapsible history. Use Ctrl+Enter (Cmd+Enter on Mac) to generate, arrow keys to browse a batch, and Escape to leave fullscreen. Grid shows a batch side by side. Compare reveals an original reference over the result. Send to Workflow selects the result as an outfit for poses. Reference labels are local notes.

- **Simultaneous Create requests** run up to four images at once by default. Settings lets you select 1–8 per browser tab. Each submission snapshots its own inputs, and extra images wait in submission order. Use History → In progress to select or cancel one image, or Cancel all to stop all Create jobs. Lowering the limit leaves active requests running. Switching views keeps the queue alive. Reloading leaves unfinished images in history as interrupted for manual retry. Workflow uses its own limit.
- **Generation history** saves each submitted prompt, model, seed, and reference images before generation starts. Successful results are downloaded into IndexedDB as image blobs. History includes failed, cancelled, and interrupted runs; restore inputs to retry a run or use its image as a reference.
- **Workflow** is a separate tab for reference → outfit → poses. Upload the original person references, generate outfit candidates, and choose **Use for poses** on a result. Add pose prompts with 1–4 images each, then run one pose or all checked poses. Each pose uses the chosen outfit image. Changing the choice flags older results without rerunning them. **Generate another** and **Retry unsuccessful** reuse the attempt’s original inputs; the Run buttons use the current prompt, settings, and chosen reference. The chain saves automatically in this browser, runs at most two requests at once, and continues when switching tabs. Earlier attempts remain available for preview, download, or saving to Library.
- **Library** supports titles, collections, comma-separated tags, favorites, search, sorting, multi-image import, and undo for the most recent removal. Saving a generation again updates the same library asset while preserving its organization.
- **Local storage** keeps images and history in this browser. Clearing browser site data removes them. Existing IndexedDB images and legacy localStorage images are preserved during upgrade. If a provider URL cannot be downloaded, the canvas remains usable and shows a warning to download the image manually.
- **Video backend** requires explicit allowed folders and an access token. See [backend setup](README_BACKEND.md).

Run `npm test` for file-access restrictions, generation snapshots, storage migration, and library persistence checks. Run `npm run build` to verify the production bundle.

## Features

In **Workflow → Pose sets**, save a named set of pose prompts, image counts, and checked states. Choose a saved set and **Load poses** to reuse it with the current outfit; loading replaces the pose list and offers **Undo load**. **Update saved set** stores edits to an existing set. Pose sets are stored locally in this browser and do not include generated images or outfit references.

Already have an outfit image? In Workflow, drag an image into the **Upload outfit image** box or use its upload button to add it alongside generated outfits and select it for poses immediately. Clipboard paste continues to add images to the generic **Input Images** area. Uploads save locally, remain selectable after reload, and do not require an API key or a base generation.

- 🎨 **Image Upload**: Drag & drop, paste from clipboard, or click to upload images
- 📝 **JSON Prompt Editor**: Syntax-highlighted JSON editor with real-time validation
- 🔄 **Flexible Prompts**: Supports both JSON and plain text prompts
- 🖼️ **Image Generation**: Generate images from scratch or edit existing ones
- 💾 **API Key Management**: API key stored locally in the browser
- 🎯 **Modern UI**: Beautiful, responsive design with smooth animations

## Getting Started

### Installation

```bash
npm install
```

### Development

```bash
npm run dev
```

The app will open at `http://localhost:3000`

### Build

```bash
npm run build
```

## Usage

1. **Enter API Key**: Open Connection settings from the header and add your OpenRouter API key
2. **Upload Image** (optional): Drag, drop, paste, or click to upload an image
3. **Enter Prompt**: 
   - Use plain text for simple prompts
   - Optionally select JSON for highlighting or Form to edit valid structured prompts
4. **Generate**: Click the "Generate Image" button
5. **Download**: Save your generated image

Generation defaults to `bytedance-seed/seedream-5-0-flash`. Select another available OpenRouter image generation model in Generation Settings.

## JSON Prompt Format

Text is the default editor. Brackets and braces never switch modes. Malformed JSON is sent unchanged as text in Create and Workflow. Valid objects and arrays retain structured handling, including the text field shortcut.

```json
{
  "prompt": "a beautiful sunset over mountains",
  "style": "photorealistic",
  "resolution": "4k"
}
```

## API Configuration

The default endpoint is OpenRouter's unified Image API (`https://openrouter.ai/api/v1/images`) and the default model is `bytedance-seed/seedream-5-0-flash`. Generation Settings loads available image models from OpenRouter's image models catalog.

You can override either value with Vite environment variables:

```bash
VITE_OPENROUTER_API_URL=https://openrouter.ai/api/v1/images
VITE_OPENROUTER_MODEL=bytedance-seed/seedream-5-0-flash
```

The optional endpoint field in the UI overrides `VITE_OPENROUTER_API_URL`. The OpenRouter API key is stored locally in the browser and sent as a Bearer token directly to OpenRouter.

## Technologies

- React 18
- Vite
- Monaco Editor (for JSON syntax highlighting)
- React Dropzone (for file uploads)

## License

MIT
