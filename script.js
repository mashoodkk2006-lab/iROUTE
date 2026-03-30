class IRouteApp {
  constructor() {
    this.state = {
      currentFloor: 'ground',
      selectedRoom: null,
      isNavigating: false,
      zoom: 1,
      panX: 0,
      panY: 0
    };

    this.floors = ['ground', 'floor1', 'floor2', 'floor3'];
    this.mapCache = {}; // Cache for fetched SVGs
    
    // DOM Elements
    this.elements = {
      splash: document.getElementById('splash-screen'),
      app: document.getElementById('app'),
      mapContainer: document.getElementById('map-container'),
      floorBtns: document.querySelectorAll('.floor-btn'),
      roomCard: document.getElementById('room-card'),
      roomTitle: document.getElementById('room-title'),
      roomDesc: document.getElementById('room-desc'),
      closeCard: document.getElementById('close-card'),
      navBtn: document.getElementById('nav-to-btn'),
      navSteps: document.getElementById('nav-steps'),
      stepsList: document.getElementById('steps-list'),
      endNavBtn: document.getElementById('end-nav-btn'),
      searchInput: document.getElementById('search-input'),
      searchBtn: document.getElementById('search-btn'),
      zoomIn: document.getElementById('zoom-in'),
      zoomOut: document.getElementById('zoom-out'),
      zoomReset: document.getElementById('zoom-reset')
    };

    this.init();
  }

  async init() {
    // Splash screen minimum 3 seconds
    setTimeout(() => {
      this.elements.splash.classList.add('fade-out');
      this.elements.app.classList.remove('hidden');
      setTimeout(() => this.elements.splash.style.display = 'none', 500);
    }, 3000);

    this.bindEvents();
    await this.loadFloor('ground');
  }

  bindEvents() {
    // Floor Switching
    this.elements.floorBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        const floor = e.target.dataset.floor;
        this.switchFloor(floor);
      });
    });

    // Room Card Actions
    this.elements.closeCard.addEventListener('click', () => this.deselectRoom());
    this.elements.navBtn.addEventListener('click', () => this.startNavigation(this.state.selectedRoom));
    this.elements.endNavBtn.addEventListener('click', () => this.endNavigation());

    // Search
    this.elements.searchBtn.addEventListener('click', () => this.handleSearch());
    this.elements.searchInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.handleSearch();
    });

    // Zoom Controls
    this.elements.zoomIn.addEventListener('click', () => this.handleZoom(0.2));
    this.elements.zoomOut.addEventListener('click', () => this.handleZoom(-0.2));
    this.elements.zoomReset.addEventListener('click', () => this.resetView());

    // Pan (Pointer Events)
    this.initPanZoom();
  }

  initPanZoom() {
    const container = this.elements.mapContainer;
    let isDragging = false;
    let startX, startY;

    container.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.room')) return; // let room clicks pass through
      isDragging = true;
      startX = e.clientX - this.state.panX;
      startY = e.clientY - this.state.panY;
      container.setPointerCapture(e.pointerId);
    });

    container.addEventListener('pointermove', (e) => {
      if (!isDragging) return;
      e.preventDefault();
      this.state.panX = e.clientX - startX;
      this.state.panY = e.clientY - startY;
      this.applyTransform();
    });

    container.addEventListener('pointerup', (e) => {
      isDragging = false;
      container.releasePointerCapture(e.pointerId);
    });
    
    container.addEventListener('pointercancel', () => isDragging = false);

    // Mouse wheel zoom
    container.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.1 : 0.1;
      this.handleZoom(delta);
    }, { passive: false });
  }

  handleZoom(delta) {
    this.state.zoom = Math.max(0.5, Math.min(3, this.state.zoom + delta));
    this.applyTransform();
  }

  resetView() {
    this.state.zoom = 1;
    this.state.panX = 0;
    this.state.panY = 0;
    this.applyTransform();
    this.deselectRoom();
    this.endNavigation();
  }

  applyTransform() {
    const svgDiv = this.elements.mapContainer.querySelector('.map-wrapper');
    if (svgDiv) {
      svgDiv.style.transform = `translate(${this.state.panX}px, ${this.state.panY}px) scale(${this.state.zoom})`;
    }
  }

  async switchFloor(floorId) {
    if (this.state.currentFloor === floorId && this.elements.mapContainer.querySelector('.map-wrapper')) return;
    
    // Update UI
    this.elements.floorBtns.forEach(btn => btn.classList.remove('active'));
    document.querySelector(`.floor-btn[data-floor="${floorId}"]`).classList.add('active');
    this.state.currentFloor = floorId;
    
    this.deselectRoom();
    if(this.state.isNavigating) this.drawInterFloorPath();
    
    await this.loadFloor(floorId);
  }

  async loadFloor(floorId) {
    this.elements.mapContainer.innerHTML = '<div class="map-loader"><div class="spinner dark"></div></div>';
    
    let svgData = this.mapCache[floorId];
    if (!svgData) {
      try {
        const response = await fetch(`map-${floorId}.svg`);
        // If fetch fails (like running locally without server), we will handle gracefully
        if (!response.ok) throw new Error('Network response was not ok');
        svgData = await response.text();
        this.mapCache[floorId] = svgData;
      } catch (err) {
        console.error("Failed to fetch SVG, returning empty map.", err);
        return;
      }
    }

    const wrapper = document.createElement('div');
    wrapper.className = 'map-wrapper';
    wrapper.style.width = '100%';
    wrapper.style.height = '100%';
    wrapper.style.transition = 'transform 0.1s ease';
    wrapper.innerHTML = svgData;
    
    this.elements.mapContainer.innerHTML = '';
    this.elements.mapContainer.appendChild(wrapper);
    
    const svgObj = wrapper.querySelector('svg');
    if (svgObj) {
      svgObj.classList.add('campus-map');
      // Set to viewBox for proper responsive scaling
      svgObj.setAttribute('width', '100%');
      svgObj.setAttribute('height', '100%');
    }

    this.applyTransform();
    this.attachRoomListeners();
    
    if (this.state.isNavigating) {
      this.drawInterFloorPath();
    }
  }

  attachRoomListeners() {
    const rooms = this.elements.mapContainer.querySelectorAll('.room');
    rooms.forEach(room => {
      // Create label title if available
      let labelEl = room.parentNode.querySelector(`.room-label[data-for="${room.id}"]`);
      let roomName = labelEl ? labelEl.textContent : (room.id || 'Room').replace(/-/g, ' ');

      // Make clickable
      room.addEventListener('pointerdown', (e) => {
        this.touchStart = Date.now();
      });

      room.addEventListener('pointerup', (e) => {
        if (Date.now() - this.touchStart < 300) { // Only count as tap, not drag
          if (this.state.selectedRoom && this.state.selectedRoom.id === room.id) {
            // Second Tap on SAME room
            this.startNavigation(room);
          } else {
            // First Tap
            this.selectRoom(room, roomName);
          }
        }
      });
    });
  }

  selectRoom(room, roomName) {
    this.deselectRoom();

    this.state.selectedRoom = room;
    room.classList.add('active');

    // Pan to center the room (optional, omitted for simplicity to prevent jumpiness)
    
    // Show Card
    this.elements.roomTitle.textContent = roomName.toUpperCase();
    this.elements.roomDesc.textContent = `Located on ${this.state.currentFloor.replace('floor', 'Floor ').replace(/^ground/, 'Ground Floor')}`;
    this.elements.roomCard.classList.remove('hidden');
  }

  deselectRoom() {
    if (this.state.selectedRoom) {
      this.state.selectedRoom.classList.remove('active');
      this.state.selectedRoom = null;
    }
    this.elements.roomCard.classList.add('hidden');
    
    // If we're not navigating, remove visual indication
    if(!this.state.isNavigating) {
      this.removePath();
    }
  }

  startNavigation(room) {
    if (!room) return;
    this.state.isNavigating = true;
    this.elements.roomCard.classList.add('hidden');
    this.elements.navSteps.classList.remove('hidden');
    
    const destFloor = this.state.currentFloor;
    this.state.navDestination = { id: room.id, floor: destFloor, element: room };

    this.populateSteps(room.id, destFloor);
    this.drawPath(room);
  }

  endNavigation() {
    this.state.isNavigating = false;
    this.state.navDestination = null;
    this.elements.navSteps.classList.add('hidden');
    this.removePath();
    if(this.state.selectedRoom) {
      this.state.selectedRoom.classList.remove('active');
      this.state.selectedRoom = null;
    }
  }

  populateSteps(roomId, destFloor) {
    this.elements.stepsList.innerHTML = '';
    
    const formattedDest = roomId.replace(/-/g, ' ').toUpperCase();
    
    if (destFloor === 'ground') {
      this.addStep('ph-map-pin', 'Start at ENTRANCE');
      this.addStep('ph-arrow-up', 'Go straight along the corridor');
      this.addStep('ph-flag-checkered', `Arrive at ${formattedDest}`);
    } else {
      this.addStep('ph-map-pin', 'Start at ENTRANCE (Ground Floor)');
      this.addStep('ph-stairs', `Take stairs to ${destFloor.replace('floor', 'Floor ')}`);
      if (this.state.currentFloor !== destFloor) {
        this.addStep('ph-warning-circle', `<span style="color:#ef4444">Current Location: Navigate to ${destFloor} first!</span>`);
      } else {
        this.addStep('ph-arrow-up', 'Go straight along the corridor');
        this.addStep('ph-flag-checkered', `Arrive at ${formattedDest}`);
      }
    }
  }

  addStep(iconClass, text) {
    const li = document.createElement('li');
    li.innerHTML = `<i class="ph ${iconClass}"></i> ${text}`;
    this.elements.stepsList.appendChild(li);
  }

  drawPath(room) {
    this.removePath();
    const svgObj = this.elements.mapContainer.querySelector('svg');
    if (!svgObj) return;

    // Get room bounding box relative to SVG
    const roomBBox = room.getBBox();
    const roomCX = roomBBox.x + roomBBox.width / 2;
    const roomCY = roomBBox.y + roomBBox.height / 2;

    const corridorX = 400; // Hardcoded middle corridor logic assuming 800 width SVG
    
    let pathStr = "";
    if (this.state.currentFloor === 'ground') {
      const entranceY = 1100;
      pathStr = `M ${corridorX} ${entranceY} L ${corridorX} ${roomCY} L ${roomCX} ${roomCY}`;
    } else {
      const stairsY = 1100; // Assume stairs are at the bottom just like entrance
      pathStr = `M ${corridorX} ${stairsY} L ${corridorX} ${roomCY} L ${roomCX} ${roomCY}`;
    }

    const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    pathEl.setAttribute('d', pathStr);
    pathEl.setAttribute('class', 'route-path active');
    pathEl.setAttribute('id', 'current-route');
    
    // Add path before labels so it appears under text
    svgObj.insertBefore(pathEl, svgObj.lastElementChild);
  }

  drawInterFloorPath() {
    const dest = this.state.navDestination;
    if (!dest) return;
    
    if (this.state.currentFloor === dest.floor) {
      // Re-find the element in current DOM
      const room = document.getElementById(dest.id);
      if(room) { room.classList.add('active'); this.drawPath(room); }
      this.populateSteps(dest.id, dest.floor);
    } else {
      // Show path to stairs
      this.removePath();
      const svgObj = this.elements.mapContainer.querySelector('svg');
      if(svgObj) {
        const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        const startY = this.state.currentFloor === 'ground' ? 1100 : 100;
        const endY = this.state.currentFloor === 'ground' ? 1000 : 1100; // simple visual path to stairs
        pathEl.setAttribute('d', `M 400 1100 L 400 1000`);
        pathEl.setAttribute('class', 'route-path active');
        pathEl.setAttribute('id', 'current-route');
        svgObj.appendChild(pathEl);
      }
      this.populateSteps(dest.id, dest.floor);
    }
  }

  removePath() {
    const path = document.getElementById('current-route');
    if (path) path.remove();
  }

  handleSearch() {
    const term = this.elements.searchInput.value.toLowerCase().trim();
    if(!term) return;
    
    const svgObj = this.elements.mapContainer.querySelector('svg');
    if(svgObj) {
      // Basic search logic within current floor
      const roomLabels = svgObj.querySelectorAll('.room-label');
      let foundRoom = false;
      
      roomLabels.forEach(label => {
        if(label.textContent.toLowerCase().includes(term)) {
          const roomId = label.getAttribute('data-for');
          const room = document.getElementById(roomId);
          if(room) {
            this.selectRoom(room, label.textContent);
            foundRoom = true;
          }
        }
      });
      
      if(!foundRoom) {
        alert("Room not found on this floor. Please check other floors.");
      }
    }
  }
}

// Initialize App
const app = new IRouteApp();
window.app = app; // Expose for inline onclick handlers
