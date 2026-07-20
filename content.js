(() => {
	if (globalThis.__witnessCropUiInitialized) {
		return;
	}
	globalThis.__witnessCropUiInitialized = true;

	let cleanupActiveOverlay = null;

	function normalizeUrl(url) {
		try {
			return new URL(String(url || ""), window.location.href).href;
		} catch {
			return String(url || "").trim();
		}
	}

	function isVisibleImage(img) {
		if (!img) return false;
		const rect = img.getBoundingClientRect();
		return rect.width > 8 && rect.height > 8;
	}

	function findTargetImageBySrc(srcUrl) {
		const target = normalizeUrl(srcUrl);
		const images = Array.from(document.images || []).filter(isVisibleImage);
		if (!images.length) return null;

		const exact = images.filter((img) => {
			const a = normalizeUrl(img.currentSrc || img.src);
			return a === target;
		});

		const pool = exact.length ? exact : images;
		pool.sort((a, b) => {
			const ra = a.getBoundingClientRect();
			const rb = b.getBoundingClientRect();
			return rb.width * rb.height - ra.width * ra.height;
		});

		return pool[0] || null;
	}

	function clamp(value, min, max) {
		return Math.max(min, Math.min(max, value));
	}

	function startPhotoCropSelection(srcUrl) {
		if (cleanupActiveOverlay) {
			cleanupActiveOverlay();
			cleanupActiveOverlay = null;
		}

		const targetImage = findTargetImageBySrc(srcUrl);
		if (!targetImage) {
			alert("Could not find the selected image on the page.");
			return;
		}

		const imageRect = targetImage.getBoundingClientRect();
		if (imageRect.width < 8 || imageRect.height < 8) {
			alert("Image is too small to crop.");
			return;
		}

		const overlay = document.createElement("div");
		overlay.style.position = "fixed";
		overlay.style.left = "0";
		overlay.style.top = "0";
		overlay.style.width = "100vw";
		overlay.style.height = "100vh";
		overlay.style.zIndex = "2147483647";
		overlay.style.background = "rgba(0, 0, 0, 0.22)";
		overlay.style.cursor = "crosshair";

		const targetOutline = document.createElement("div");
		targetOutline.style.position = "fixed";
		targetOutline.style.left = `${imageRect.left}px`;
		targetOutline.style.top = `${imageRect.top}px`;
		targetOutline.style.width = `${imageRect.width}px`;
		targetOutline.style.height = `${imageRect.height}px`;
		targetOutline.style.border = "2px solid #00d0ff";
		targetOutline.style.boxSizing = "border-box";
		targetOutline.style.pointerEvents = "none";

		const selection = document.createElement("div");
		selection.style.position = "fixed";
		selection.style.border = "2px solid #4caf50";
		selection.style.background = "rgba(76, 175, 80, 0.20)";
		selection.style.boxSizing = "border-box";
		selection.style.pointerEvents = "none";
		selection.style.display = "none";

		const hint = document.createElement("div");
		hint.textContent = "1) Drag on the image to select an area. 2) Click Search (or press Enter). (Esc cancels)";
		hint.style.position = "fixed";
		hint.style.left = "0";
		hint.style.top = "0";
		hint.style.padding = "8px 10px";
		hint.style.background = "rgba(0, 0, 0, 0.82)";
		hint.style.color = "#fff";
		hint.style.borderRadius = "6px";
		hint.style.font = "13px sans-serif";
		hint.style.maxWidth = "420px";

		const controls = document.createElement("div");
		controls.style.position = "fixed";
		controls.style.left = "16px";
		controls.style.top = "16px";
		controls.style.display = "flex";
		controls.style.gap = "8px";
		controls.style.display = "none";

		const confirmBtn = document.createElement("button");
		confirmBtn.textContent = "Search";
		confirmBtn.style.padding = "8px 10px";
		confirmBtn.style.border = "0";
		confirmBtn.style.borderRadius = "6px";
		confirmBtn.style.background = "#2e7d32";
		confirmBtn.style.color = "#fff";
		confirmBtn.style.font = "13px sans-serif";
		confirmBtn.style.cursor = "pointer";

		const saveBtn = document.createElement("button");
		saveBtn.textContent = "Save";
		saveBtn.style.padding = "8px 10px";
		saveBtn.style.border = "0";
		saveBtn.style.borderRadius = "6px";
		saveBtn.style.background = "#1565c0";
		saveBtn.style.color = "#fff";
		saveBtn.style.font = "13px sans-serif";
		saveBtn.style.cursor = "pointer";

		const cancelBtn = document.createElement("button");
		cancelBtn.textContent = "Cancel";
		cancelBtn.style.padding = "8px 10px";
		cancelBtn.style.border = "0";
		cancelBtn.style.borderRadius = "6px";
		cancelBtn.style.background = "#b71c1c";
		cancelBtn.style.color = "#fff";
		cancelBtn.style.font = "13px sans-serif";
		cancelBtn.style.cursor = "pointer";

		controls.appendChild(confirmBtn);
		controls.appendChild(saveBtn);
		controls.appendChild(cancelBtn);

		const enterTip = document.createElement("div");
		enterTip.textContent = "After selecting area: click Search or press Enter";
		enterTip.style.position = "fixed";
		enterTip.style.left = "0";
		enterTip.style.top = "0";
		enterTip.style.padding = "8px 10px";
		enterTip.style.background = "rgba(46, 125, 50, 0.9)";
		enterTip.style.color = "#fff";
		enterTip.style.borderRadius = "6px";
		enterTip.style.font = "13px sans-serif";
		enterTip.style.maxWidth = "420px";

		overlay.appendChild(targetOutline);
		overlay.appendChild(selection);
		overlay.appendChild(hint);
		overlay.appendChild(controls);
		overlay.appendChild(enterTip);
		document.documentElement.appendChild(overlay);

		let dragStart = null;
		let dragEnd = null;
		let hasSelection = false;
		let isDragging = false;

		function placeGuideAndTip() {
			const margin = 8;

			const hintWidth = hint.offsetWidth || 320;
			const hintHeight = hint.offsetHeight || 36;
			const hintLeft = clamp(imageRect.left, margin, Math.max(margin, window.innerWidth - hintWidth - margin));
			const hintTop = clamp(imageRect.top - hintHeight - margin, margin, Math.max(margin, window.innerHeight - hintHeight - margin));

			hint.style.left = `${hintLeft}px`;
			hint.style.top = `${hintTop}px`;

			const tipWidth = enterTip.offsetWidth || 320;
			const tipHeight = enterTip.offsetHeight || 36;
			const tipLeft = clamp(imageRect.left, margin, Math.max(margin, window.innerWidth - tipWidth - margin));
			const tipTop = clamp(imageRect.bottom + margin, margin, Math.max(margin, window.innerHeight - tipHeight - margin));

			enterTip.style.left = `${tipLeft}px`;
			enterTip.style.top = `${tipTop}px`;
		}

		function isUiTarget(node) {
			return controls.contains(node) || hint.contains(node) || enterTip.contains(node);
		}

		placeGuideAndTip();

		function pointInImage(clientX, clientY) {
			return (
				clientX >= imageRect.left &&
				clientX <= imageRect.right &&
				clientY >= imageRect.top &&
				clientY <= imageRect.bottom
			);
		}

		function clampToImage(clientX, clientY) {
			return {
				x: clamp(clientX, imageRect.left, imageRect.right),
				y: clamp(clientY, imageRect.top, imageRect.bottom),
			};
		}

		function renderSelection() {
			if (!dragStart || !dragEnd) return;

			const left = Math.min(dragStart.x, dragEnd.x);
			const top = Math.min(dragStart.y, dragEnd.y);
			const right = Math.max(dragStart.x, dragEnd.x);
			const bottom = Math.max(dragStart.y, dragEnd.y);
			const width = right - left;
			const height = bottom - top;

			selection.style.display = "block";
			selection.style.left = `${left}px`;
			selection.style.top = `${top}px`;
			selection.style.width = `${width}px`;
			selection.style.height = `${height}px`;
			hasSelection = width >= 6 && height >= 6;

			if (hasSelection) {
				controls.style.display = "flex";

				const margin = 8;
				const desiredLeft = left;
				const desiredTop = bottom + margin;
				const controlsWidth = controls.offsetWidth || 180;
				const controlsHeight = controls.offsetHeight || 40;

				let finalLeft = clamp(desiredLeft, margin, Math.max(margin, window.innerWidth - controlsWidth - margin));
				let finalTop = desiredTop;

				if (finalTop + controlsHeight > window.innerHeight - margin) {
					finalTop = top - controlsHeight - margin;
				}

				finalTop = clamp(finalTop, margin, Math.max(margin, window.innerHeight - controlsHeight - margin));

				controls.style.left = `${finalLeft}px`;
				controls.style.top = `${finalTop}px`;
			} else {
				controls.style.display = "none";
			}
		}

		function getSelectionRatios() {
			if (!dragStart || !dragEnd || !hasSelection) {
				return null;
			}

			const left = Math.min(dragStart.x, dragEnd.x);
			const top = Math.min(dragStart.y, dragEnd.y);
			const right = Math.max(dragStart.x, dragEnd.x);
			const bottom = Math.max(dragStart.y, dragEnd.y);

			return {
				x: (left - imageRect.left) / imageRect.width,
				y: (top - imageRect.top) / imageRect.height,
				w: (right - left) / imageRect.width,
				h: (bottom - top) / imageRect.height,
			};
		}

		function finishWithSelection() {
			const crop = getSelectionRatios();
			if (!crop) {
				alert("Select an area first.");
				return;
			}

			cleanup();
			chrome.runtime.sendMessage({
				action: "photo-crop-selection",
				srcUrl,
				crop,
			});
		}

		function saveSelection() {
			const crop = getSelectionRatios();
			if (!crop) {
				alert("Select an area first.");
				return;
			}

			cleanup();
			chrome.runtime.sendMessage({
				action: "photo-crop-save",
				srcUrl,
				crop,
			});
		}

		function onPointerDown(event) {
			if (isUiTarget(event.target)) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			if (!pointInImage(event.clientX, event.clientY)) {
				return;
			}

			isDragging = true;
			const pt = clampToImage(event.clientX, event.clientY);
			dragStart = pt;
			dragEnd = pt;
			renderSelection();
		}

		function onPointerMove(event) {
			if (!isDragging || !dragStart) return;
			event.preventDefault();
			event.stopPropagation();
			dragEnd = clampToImage(event.clientX, event.clientY);
			renderSelection();
		}

		function onPointerUp(event) {
			if (!isDragging) return;
			event.preventDefault();
			event.stopPropagation();
			isDragging = false;
			dragEnd = clampToImage(event.clientX, event.clientY);
			renderSelection();
		}

		function onKeyDown(event) {
			if (event.key === "Escape") {
				event.preventDefault();
				cleanup();
				return;
			}

			if (event.key === "Enter") {
				event.preventDefault();
				finishWithSelection();
			}
		}

		function cleanup() {
			overlay.removeEventListener("mousedown", onPointerDown, true);
			overlay.removeEventListener("mousemove", onPointerMove, true);
			overlay.removeEventListener("mouseup", onPointerUp, true);
			document.removeEventListener("keydown", onKeyDown, true);
			confirmBtn.removeEventListener("click", onConfirmClick, true);
			saveBtn.removeEventListener("click", onSaveClick, true);
			cancelBtn.removeEventListener("click", onCancelClick, true);

			if (overlay.parentNode) {
				overlay.parentNode.removeChild(overlay);
			}

			if (cleanupActiveOverlay === cleanup) {
				cleanupActiveOverlay = null;
			}
		}

		function onConfirmClick(event) {
			event.preventDefault();
			event.stopPropagation();
			finishWithSelection();
		}

		function onCancelClick(event) {
			event.preventDefault();
			event.stopPropagation();
			cleanup();
		}

		function onSaveClick(event) {
			event.preventDefault();
			event.stopPropagation();
			saveSelection();
		}

		overlay.addEventListener("mousedown", onPointerDown, true);
		overlay.addEventListener("mousemove", onPointerMove, true);
		overlay.addEventListener("mouseup", onPointerUp, true);
		document.addEventListener("keydown", onKeyDown, true);
		confirmBtn.addEventListener("click", onConfirmClick, true);
		saveBtn.addEventListener("click", onSaveClick, true);
		cancelBtn.addEventListener("click", onCancelClick, true);

		cleanupActiveOverlay = cleanup;
	}

	chrome.runtime.onMessage.addListener((message) => {
		if (!message || message.action !== "start-photo-crop") {
			return;
		}

		startPhotoCropSelection(String(message.srcUrl || ""));
	});
})();
