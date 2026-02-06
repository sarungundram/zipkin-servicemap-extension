# Zipkin Service Map Chrome Extension

Visualize your Zipkin distributed traces as an interactive service map, similar to AWS X-Ray's service map view.

![Service Map Example](docs/example.png)

## Features

- **Visual Service Graph**: See your microservices as nodes connected by edges showing call flow
- **Error Highlighting**: Services and edges with errors are highlighted in red
- **Latency Display**: Shows average latency on each service connection
- **Interactive**: Click nodes/edges for detailed metrics
- **Root Service Indicator**: The entry point service is shown as a diamond shape
- **Status Colors**:
  - 🔵 Blue: Healthy (< 5% error rate)
  - 🟠 Orange: Warning (5-20% error rate)
  - 🔴 Red: Error (> 20% error rate)

## Installation

### From Source (Developer Mode)

1. Clone or download this repository
2. Generate icons (see below) or use placeholder images
3. Open Chrome and navigate to `chrome://extensions/`
4. Enable **Developer mode** (toggle in top right)
5. Click **Load unpacked**
6. Select the `zipkin-servicemap-extension` folder

### Generate Icons

Open `icons/generate-icons.html` in a browser, right-click each icon, and save as:
- `icon16.png`
- `icon48.png`
- `icon128.png`

Or use any 16x16, 48x48, and 128x128 PNG images.

## Usage

1. Navigate to your Zipkin UI (e.g., `http://localhost:9411/zipkin`)
2. Open a trace detail page (click on any trace)
3. Either:
   - Click the **🗺️ Service Map** button that appears in the page, OR
   - Click the extension icon in Chrome toolbar and click **Open Service Map**
4. Explore the interactive graph:
   - **Pan**: Click and drag
   - **Zoom**: Mouse wheel or +/- buttons
   - **Details**: Click any node or edge
   - **Fit**: Click ⊡ button to fit all nodes in view
   - **Close**: Press ESC or click ✕

## Configuration Options

In the extension popup:
- **Show latency on edges**: Display average latency in milliseconds
- **Highlight errors in red**: Use red color for error services/edges

## How It Works

1. The extension detects when you're on a Zipkin trace page
2. It extracts the trace ID from the URL
3. Fetches the full trace data via Zipkin's API (`/api/v2/trace/{traceId}`)
4. Transforms spans into a service graph:
   - Each unique service becomes a node
   - Parent-child span relationships become edges
   - Metrics (duration, errors) are aggregated per service/edge
5. Renders an interactive graph using [Cytoscape.js](https://js.cytoscape.org/)

## Supported Zipkin Versions

- Zipkin UI v2.x
- Zipkin API v2

## Troubleshooting

### "Please navigate to a trace detail page"
Make sure your URL contains `/traces/{traceId}`. The extension needs a specific trace to visualize.

### Extension not appearing
- Check that the Zipkin URL matches the host permissions in manifest.json
- Try reloading the extension in `chrome://extensions`

### CORS errors
If your Zipkin server has CORS restrictions, you may need to:
- Configure Zipkin to allow your origin
- Use a browser extension to bypass CORS (development only)

## Development

### Project Structure
```
zipkin-servicemap-extension/
├── manifest.json        # Chrome extension manifest (v3)
├── popup.html           # Extension popup UI
├── js/
│   ├── popup.js         # Popup logic
│   └── content.js       # Main content script (trace extraction + graph)
├── css/
│   └── servicemap.css   # Modal and graph styles
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

### Dependencies
- [Cytoscape.js](https://js.cytoscape.org/) - Loaded from CDN at runtime

## License

MIT License - Feel free to modify and distribute.

## Contributing

Contributions welcome! Ideas for improvements:
- [ ] Support for aggregate views (multiple traces)
- [ ] Export graph as image
- [ ] Custom layout options
- [ ] Dark mode
- [ ] Trace comparison view
