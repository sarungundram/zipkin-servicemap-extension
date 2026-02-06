// Content script - runs on Zipkin pages
(function() {
  'use strict';

  let serviceMapModal = null;

  // Listen for messages from popup
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'openServiceMap') {
      extractAndShowServiceMap(request.options)
        .then(() => sendResponse({ success: true }))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true; // Keep channel open for async response
    }
  });

  // Extract trace ID from URL
  function getTraceIdFromUrl() {
    const url = window.location.href;
    // Match patterns like /traces/abc123 or /zipkin/traces/abc123
    const match = url.match(/\/traces\/([a-f0-9]+)/i);
    return match ? match[1] : null;
  }

  // Fetch trace data from Zipkin API
  async function fetchTraceData(traceId) {
    // Try to determine the Zipkin API base URL
    const baseUrl = window.location.origin;
    const pathPrefix = window.location.pathname.split('/traces')[0] || '';
    
    const apiUrl = `${baseUrl}${pathPrefix}/api/v2/trace/${traceId}`;
    
    const response = await fetch(apiUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch trace: ${response.status}`);
    }
    return response.json();
  }

  // Transform Zipkin spans into service map data
  function transformToServiceMap(spans) {
    const services = new Map();
    const edges = new Map();
    const spanMap = new Map();

    // First pass: index spans and collect services
    spans.forEach(span => {
      spanMap.set(span.id, span);
      
      const serviceName = span.localEndpoint?.serviceName || 'unknown';
      
      if (!services.has(serviceName)) {
        services.set(serviceName, {
          id: serviceName,
          name: serviceName,
          spanCount: 0,
          totalDuration: 0,
          errorCount: 0,
          spans: []
        });
      }
      
      const service = services.get(serviceName);
      service.spanCount++;
      service.totalDuration += span.duration || 0;
      service.spans.push(span);
      
      // Check for errors
      if (span.tags?.error || span.tags?.['http.status_code']?.startsWith('5')) {
        service.errorCount++;
      }
    });

    // Second pass: build edges based on parent-child relationships
    spans.forEach(span => {
      if (span.parentId) {
        const parentSpan = spanMap.get(span.parentId);
        if (parentSpan) {
          const sourceService = parentSpan.localEndpoint?.serviceName || 'unknown';
          const targetService = span.localEndpoint?.serviceName || 'unknown';
          
          if (sourceService !== targetService) {
            const edgeKey = `${sourceService}->${targetService}`;
            
            if (!edges.has(edgeKey)) {
              edges.set(edgeKey, {
                id: edgeKey,
                source: sourceService,
                target: targetService,
                callCount: 0,
                totalDuration: 0,
                errorCount: 0
              });
            }
            
            const edge = edges.get(edgeKey);
            edge.callCount++;
            edge.totalDuration += span.duration || 0;
            
            if (span.tags?.error || span.tags?.['http.status_code']?.startsWith('5')) {
              edge.errorCount++;
            }
          }
        }
      }
    });

    // Find root service
    const rootSpan = spans.find(s => !s.parentId);
    const rootService = rootSpan?.localEndpoint?.serviceName || 'unknown';

    return {
      services: Array.from(services.values()),
      edges: Array.from(edges.values()),
      rootService,
      traceId: spans[0]?.traceId
    };
  }

  // Create and show the service map modal
  async function extractAndShowServiceMap(options) {
    const traceId = getTraceIdFromUrl();
    
    if (!traceId) {
      // Try to get trace data from page if already loaded
      throw new Error('Please navigate to a trace detail page (URL should contain /traces/{traceId})');
    }

    const spans = await fetchTraceData(traceId);
    const mapData = transformToServiceMap(spans);
    
    showServiceMapModal(mapData, options);
  }

  // Inject and display the service map
  function showServiceMapModal(mapData, options) {
    // Remove existing modal if present
    if (serviceMapModal) {
      serviceMapModal.remove();
    }

    // Create modal container
    serviceMapModal = document.createElement('div');
    serviceMapModal.id = 'zipkin-servicemap-modal';
    serviceMapModal.innerHTML = `
      <div class="zsm-overlay"></div>
      <div class="zsm-container">
        <div class="zsm-header">
          <h2>🗺️ Service Map - Trace ${mapData.traceId?.substring(0, 8) || 'Unknown'}</h2>
          <div class="zsm-controls">
            <button id="zsm-fit" title="Fit to view">⊡</button>
            <button id="zsm-zoom-in" title="Zoom in">+</button>
            <button id="zsm-zoom-out" title="Zoom out">−</button>
            <button id="zsm-close" title="Close">✕</button>
          </div>
        </div>
        <div class="zsm-body">
          <div id="zsm-graph"></div>
          <div id="zsm-details" class="zsm-details">
            <h3>Service Details</h3>
            <p class="zsm-hint">Click a node or edge to see details</p>
          </div>
        </div>
        <div class="zsm-legend">
          <span class="zsm-legend-item"><span class="zsm-dot zsm-healthy"></span> Healthy</span>
          <span class="zsm-legend-item"><span class="zsm-dot zsm-warning"></span> Warning (&gt;5% errors)</span>
          <span class="zsm-legend-item"><span class="zsm-dot zsm-error"></span> Error (&gt;20% errors)</span>
          <span class="zsm-legend-item"><span class="zsm-line"></span> Call flow</span>
        </div>
      </div>
    `;

    document.body.appendChild(serviceMapModal);

    // Load Cytoscape and render
    loadCytoscape().then(() => {
      renderGraph(mapData, options);
    });

    // Event handlers
    document.getElementById('zsm-close').onclick = () => serviceMapModal.remove();
    document.querySelector('.zsm-overlay').onclick = () => serviceMapModal.remove();
    document.getElementById('zsm-fit').onclick = () => window.zsmCy?.fit();
    document.getElementById('zsm-zoom-in').onclick = () => window.zsmCy?.zoom(window.zsmCy.zoom() * 1.2);
    document.getElementById('zsm-zoom-out').onclick = () => window.zsmCy?.zoom(window.zsmCy.zoom() / 1.2);
    
    // ESC to close
    document.addEventListener('keydown', function escHandler(e) {
      if (e.key === 'Escape' && serviceMapModal) {
        serviceMapModal.remove();
        document.removeEventListener('keydown', escHandler);
      }
    });
  }

  // Load Cytoscape.js dynamically
  function loadCytoscape() {
    return new Promise((resolve, reject) => {
      if (window.cytoscape) {
        resolve();
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://unpkg.com/cytoscape@3.28.1/dist/cytoscape.min.js';
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  // Render the graph using Cytoscape
  function renderGraph(mapData, options) {
    const { services, edges, rootService } = mapData;

    // Build Cytoscape elements
    const elements = [];

    // Add nodes (services)
    services.forEach(service => {
      const errorRate = service.spanCount > 0 ? service.errorCount / service.spanCount : 0;
      let status = 'healthy';
      if (errorRate > 0.2) status = 'error';
      else if (errorRate > 0.05) status = 'warning';

      elements.push({
        data: {
          id: service.id,
          label: service.name,
          spanCount: service.spanCount,
          avgDuration: service.spanCount > 0 ? Math.round(service.totalDuration / service.spanCount / 1000) : 0,
          errorCount: service.errorCount,
          errorRate: Math.round(errorRate * 100),
          status: status,
          isRoot: service.id === rootService
        }
      });
    });

    // Add edges
    edges.forEach(edge => {
      const avgLatency = edge.callCount > 0 ? Math.round(edge.totalDuration / edge.callCount / 1000) : 0;
      const hasError = edge.errorCount > 0;

      elements.push({
        data: {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          label: options.showLatency ? `${avgLatency}ms` : '',
          callCount: edge.callCount,
          avgLatency: avgLatency,
          errorCount: edge.errorCount,
          hasError: hasError && options.showErrorRate
        }
      });
    });

    // Initialize Cytoscape
    const cy = cytoscape({
      container: document.getElementById('zsm-graph'),
      elements: elements,
      style: [
        {
          selector: 'node',
          style: {
            'label': 'data(label)',
            'text-valign': 'bottom',
            'text-margin-y': 8,
            'font-size': '12px',
            'font-weight': '600',
            'color': '#333',
            'background-color': '#4fc3f7',
            'border-width': 3,
            'border-color': '#0288d1',
            'width': 50,
            'height': 50,
            'shape': 'ellipse'
          }
        },
        {
          selector: 'node[status="warning"]',
          style: {
            'background-color': '#ffb74d',
            'border-color': '#f57c00'
          }
        },
        {
          selector: 'node[status="error"]',
          style: {
            'background-color': '#ef5350',
            'border-color': '#c62828'
          }
        },
        {
          selector: 'node[isRoot]',
          style: {
            'shape': 'diamond',
            'width': 60,
            'height': 60,
            'border-width': 4
          }
        },
        {
          selector: 'edge',
          style: {
            'width': 2,
            'line-color': '#90a4ae',
            'target-arrow-color': '#90a4ae',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'label': 'data(label)',
            'font-size': '10px',
            'color': '#666',
            'text-background-color': '#fff',
            'text-background-opacity': 0.8,
            'text-background-padding': '2px'
          }
        },
        {
          selector: 'edge[hasError]',
          style: {
            'line-color': '#ef5350',
            'target-arrow-color': '#ef5350',
            'line-style': 'dashed'
          }
        },
        {
          selector: ':selected',
          style: {
            'border-color': '#1565c0',
            'border-width': 4,
            'line-color': '#1565c0',
            'target-arrow-color': '#1565c0'
          }
        }
      ],
      layout: {
        name: 'breadthfirst',
        directed: true,
        spacingFactor: 1.5,
        roots: rootService ? `#${CSS.escape(rootService)}` : undefined,
        padding: 50
      },
      minZoom: 0.3,
      maxZoom: 3,
      wheelSensitivity: 0.3
    });

    window.zsmCy = cy;

    // Click handlers for details panel
    cy.on('tap', 'node', function(evt) {
      const node = evt.target;
      const data = node.data();
      document.getElementById('zsm-details').innerHTML = `
        <h3>📦 ${data.label}</h3>
        <div class="zsm-detail-row"><span>Spans:</span><span>${data.spanCount}</span></div>
        <div class="zsm-detail-row"><span>Avg Duration:</span><span>${data.avgDuration}ms</span></div>
        <div class="zsm-detail-row"><span>Errors:</span><span class="${data.errorCount > 0 ? 'zsm-error-text' : ''}">${data.errorCount} (${data.errorRate}%)</span></div>
        <div class="zsm-detail-row"><span>Status:</span><span class="zsm-status-${data.status}">${data.status}</span></div>
        ${data.isRoot ? '<div class="zsm-root-badge">Root Service</div>' : ''}
      `;
    });

    cy.on('tap', 'edge', function(evt) {
      const edge = evt.target;
      const data = edge.data();
      document.getElementById('zsm-details').innerHTML = `
        <h3>🔗 ${data.source} → ${data.target}</h3>
        <div class="zsm-detail-row"><span>Calls:</span><span>${data.callCount}</span></div>
        <div class="zsm-detail-row"><span>Avg Latency:</span><span>${data.avgLatency}ms</span></div>
        <div class="zsm-detail-row"><span>Errors:</span><span class="${data.errorCount > 0 ? 'zsm-error-text' : ''}">${data.errorCount}</span></div>
      `;
    });

    // Fit to view after render
    cy.fit(50);
  }

  // Add button to Zipkin UI if on trace page
  function injectServiceMapButton() {
    const traceId = getTraceIdFromUrl();
    if (!traceId) return;

    // Check if button already exists
    if (document.getElementById('zsm-inline-btn')) return;

    // Try to find a good spot to inject the button
    const headerArea = document.querySelector('.trace-header, [class*="trace"], header, .navbar');
    if (headerArea) {
      const btn = document.createElement('button');
      btn.id = 'zsm-inline-btn';
      btn.innerHTML = '🗺️ Service Map';
      btn.className = 'zsm-inline-button';
      btn.onclick = () => extractAndShowServiceMap({ showLatency: true, showErrorRate: true });
      headerArea.appendChild(btn);
    }
  }

  // Observe DOM changes to inject button when trace loads
  const observer = new MutationObserver(() => {
    injectServiceMapButton();
  });

  observer.observe(document.body, { childList: true, subtree: true });
  
  // Initial check
  setTimeout(injectServiceMapButton, 1000);
})();
