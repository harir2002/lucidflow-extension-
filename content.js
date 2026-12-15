function showBlocked(message) {
    const notice = document.createElement('div');
    notice.setAttribute('role', 'alert');
    notice.textContent = message;
    Object.assign(notice.style, {
        position: 'fixed',
        top: '16px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: '2147483647',
        maxWidth: '480px',
        padding: '12px 16px',
        borderRadius: '8px',
        background: '#7a271a',
        color: '#fff',
        font: '14px Arial, sans-serif'
    });
    document.body.appendChild(notice);
}

// Prevent multiple injections if the user clicks the icon twice
if (!window.hasLucidFlowInjected) {
    window.hasLucidFlowInjected = true;
    chrome.runtime.sendMessage({ action: "captureTab" }, (response) => {
        if (!response || !response.image) {
            const message = response && response.error ? response.error : "Could not capture a screenshot of the current tab.";
            showBlocked(message);
            window.hasLucidFlowInjected = false;
            return;
        }

        const bgImg = new Image();
        bgImg.src = response.image;

        bgImg.onload = () => {
            showCropPreview(bgImg, window.location.href);
        };

        bgImg.onerror = () => {
            console.error("Could not load the captured screenshot.");
            window.hasLucidFlowInjected = false;
        };
    });
}

function showCropPreview(screenshot, pageUrl) {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const pixelRatio = window.devicePixelRatio || 1;
    const overlay = document.createElement('div');
    Object.assign(overlay.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '2147483646',
        overflow: 'hidden',
        cursor: 'crosshair',
        touchAction: 'none',
        userSelect: 'none'
    });
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'Select a screenshot area');

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewportWidth * pixelRatio);
    canvas.height = Math.round(viewportHeight * pixelRatio);
    Object.assign(canvas.style, {
        display: 'block',
        width: '100vw',
        height: '100vh',
        cursor: 'crosshair',
        touchAction: 'none'
    });
    overlay.appendChild(canvas);

    const toolbar = document.createElement('div');
    Object.assign(toolbar.style, {
        position: 'fixed',
        top: '18px',
        left: '50%',
        transform: 'translateX(-50%)',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: '10px 14px',
        borderRadius: '8px',
        background: '#202124',
        color: '#fff',
        font: '14px Arial, sans-serif',
        boxShadow: '0 4px 16px rgba(0,0,0,.35)',
        whiteSpace: 'nowrap',
        pointerEvents: 'auto',
        cursor: 'default'
    });
    const instruction = document.createElement('span');
    instruction.textContent = 'Drag on the screenshot to select an area - Esc cancels';
    toolbar.appendChild(instruction);

    const cropButton = document.createElement('button');
    cropButton.type = 'button';
    cropButton.textContent = 'Use selection';
    cropButton.disabled = true;
    Object.assign(cropButton.style, {
        padding: '7px 10px',
        border: '0',
        borderRadius: '5px',
        background: '#ff3b30',
        color: '#fff',
        cursor: 'pointer'
    });
    toolbar.appendChild(cropButton);

    const fullButton = document.createElement('button');
    fullButton.type = 'button';
    fullButton.textContent = 'Use full screenshot';
    Object.assign(fullButton.style, {
        padding: '7px 10px',
        border: '0',
        borderRadius: '5px',
        background: '#fff',
        color: '#202124',
        cursor: 'pointer'
    });
    toolbar.appendChild(fullButton);
    overlay.appendChild(toolbar);

    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create the screenshot selection overlay.');
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    let startPoint = null;
    let selection = null;
    let pointerPoint = null;
    let isDrawing = false;
    let dragMode = null;
    let originalSelection = null;
    let finished = false;

    const drawOverlay = () => {
        context.clearRect(0, 0, viewportWidth, viewportHeight);
        context.drawImage(screenshot, 0, 0, viewportWidth, viewportHeight);
        context.fillStyle = 'rgba(0, 0, 0, 0.48)';
        context.fillRect(0, 0, viewportWidth, viewportHeight);
        if (selection) {
            context.save();
            context.beginPath();
            context.rect(selection.x, selection.y, selection.width, selection.height);
            context.clip();
            context.drawImage(screenshot, 0, 0, viewportWidth, viewportHeight);
            context.restore();
            context.strokeStyle = '#1683ff';
            context.lineWidth = 2;
            context.strokeRect(selection.x, selection.y, selection.width, selection.height);
            for (const handle of getSelectionHandles(selection)) {
                context.fillStyle = '#fff';
                context.fillRect(handle.x - 4, handle.y - 4, 8, 8);
                context.strokeStyle = '#1683ff';
                context.lineWidth = 1.5;
                context.strokeRect(handle.x - 4, handle.y - 4, 8, 8);
            }
        }
        if (pointerPoint && !isDrawing && !selection) {
            context.beginPath();
            context.moveTo(pointerPoint.x - 16, pointerPoint.y);
            context.lineTo(pointerPoint.x + 16, pointerPoint.y);
            context.moveTo(pointerPoint.x, pointerPoint.y - 16);
            context.lineTo(pointerPoint.x, pointerPoint.y + 16);
            context.strokeStyle = '#fff';
            context.lineWidth = 4;
            context.stroke();
            context.beginPath();
            context.moveTo(pointerPoint.x - 16, pointerPoint.y);
            context.lineTo(pointerPoint.x + 16, pointerPoint.y);
            context.moveTo(pointerPoint.x, pointerPoint.y - 16);
            context.lineTo(pointerPoint.x, pointerPoint.y + 16);
            context.strokeStyle = '#ff2d2d';
            context.lineWidth = 2;
            context.stroke();
            context.beginPath();
            context.arc(pointerPoint.x, pointerPoint.y, 3, 0, Math.PI * 2);
            context.fillStyle = '#ff2d2d';
            context.fill();
        }
    };

    const getPoint = event => ({
        x: Math.max(0, Math.min(viewportWidth, event.clientX)),
        y: Math.max(0, Math.min(viewportHeight, event.clientY))
    });

    const getSelectionHandles = rect => {
        const right = rect.x + rect.width;
        const bottom = rect.y + rect.height;
        const middleX = rect.x + rect.width / 2;
        const middleY = rect.y + rect.height / 2;
        return [
            { name: 'nw', x: rect.x, y: rect.y },
            { name: 'n', x: middleX, y: rect.y },
            { name: 'ne', x: right, y: rect.y },
            { name: 'e', x: right, y: middleY },
            { name: 'se', x: right, y: bottom },
            { name: 's', x: middleX, y: bottom },
            { name: 'sw', x: rect.x, y: bottom },
            { name: 'w', x: rect.x, y: middleY }
        ];
    };

    const getHandleAt = point => selection && getSelectionHandles(selection).find(handle => (
        Math.abs(point.x - handle.x) <= 10 && Math.abs(point.y - handle.y) <= 10
    ));

    const isInsideSelection = point => selection &&
        point.x >= selection.x &&
        point.x <= selection.x + selection.width &&
        point.y >= selection.y &&
        point.y <= selection.y + selection.height;

    const getSelectionCursor = point => {
        const handle = getHandleAt(point);
        if (handle) {
            if (handle.name === 'nw' || handle.name === 'se') return 'nwse-resize';
            if (handle.name === 'ne' || handle.name === 'sw') return 'nesw-resize';
            if (handle.name === 'n' || handle.name === 's') return 'ns-resize';
            return 'ew-resize';
        }
        return isInsideSelection(point) ? 'move' : 'crosshair';
    };

    const updateSelection = point => {
        if (dragMode === 'new') {
            selection = {
                x: Math.min(startPoint.x, point.x),
                y: Math.min(startPoint.y, point.y),
                width: Math.abs(point.x - startPoint.x),
                height: Math.abs(point.y - startPoint.y)
            };
        } else if (dragMode === 'move') {
            selection = {
                ...originalSelection,
                x: Math.max(0, Math.min(
                    viewportWidth - originalSelection.width,
                    originalSelection.x + point.x - startPoint.x
                )),
                y: Math.max(0, Math.min(
                    viewportHeight - originalSelection.height,
                    originalSelection.y + point.y - startPoint.y
                ))
            };
        } else if (dragMode) {
            let left = originalSelection.x;
            let top = originalSelection.y;
            let right = originalSelection.x + originalSelection.width;
            let bottom = originalSelection.y + originalSelection.height;
            if (dragMode.includes('w')) left = Math.max(0, Math.min(point.x, right - 8));
            if (dragMode.includes('e')) right = Math.min(viewportWidth, Math.max(point.x, left + 8));
            if (dragMode.includes('n')) top = Math.max(0, Math.min(point.y, bottom - 8));
            if (dragMode.includes('s')) bottom = Math.min(viewportHeight, Math.max(point.y, top + 8));
            selection = { x: left, y: top, width: right - left, height: bottom - top };
        }
        drawOverlay();
    };

    const getSelectedImage = () => {
        if (!selection) return null;
        const scaleX = screenshot.naturalWidth / viewportWidth;
        const scaleY = screenshot.naturalHeight / viewportHeight;
        const sourceX = Math.floor(selection.x * scaleX);
        const sourceY = Math.floor(selection.y * scaleY);
        const sourceWidth = Math.min(screenshot.naturalWidth - sourceX, Math.ceil(selection.width * scaleX));
        const sourceHeight = Math.min(screenshot.naturalHeight - sourceY, Math.ceil(selection.height * scaleY));
        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = sourceWidth;
        cropCanvas.height = sourceHeight;
        const cropContext = cropCanvas.getContext('2d');
        if (!cropContext) throw new Error('Could not create the selected screenshot crop.');
        cropContext.drawImage(
            screenshot,
            sourceX, sourceY, sourceWidth, sourceHeight,
            0, 0, sourceWidth, sourceHeight
        );
        return cropCanvas.toDataURL('image/png');
    };

    const finish = imageData => {
        if (finished) return;
        finished = true;
        window.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('resize', onResize);
        overlay.remove();
        if (imageData) showFormOverlay(imageData, pageUrl);
        else window.hasLucidFlowInjected = false;
    };

    const onKeyDown = event => {
        if (event.key === 'Escape') finish(null);
    };
    const onResize = () => finish(null);

    canvas.addEventListener('pointerdown', event => {
        if (event.button !== 0 || finished) return;
        event.preventDefault();
        isDrawing = true;
        startPoint = getPoint(event);
        pointerPoint = startPoint;
        originalSelection = selection ? { ...selection } : null;
        const handle = getHandleAt(startPoint);
        if (handle) {
            dragMode = handle.name;
        } else if (isInsideSelection(startPoint)) {
            dragMode = 'move';
        } else {
            dragMode = 'new';
            selection = { x: startPoint.x, y: startPoint.y, width: 0, height: 0 };
        }
        cropButton.disabled = true;
        instruction.textContent = dragMode === 'new'
            ? 'Release to finish the selection'
            : 'Drag to adjust the selection';
        canvas.setPointerCapture(event.pointerId);
        updateSelection(startPoint);
    });
    canvas.addEventListener('pointermove', event => {
        pointerPoint = getPoint(event);
        canvas.style.cursor = getSelectionCursor(pointerPoint);
        if (isDrawing) {
            updateSelection(pointerPoint);
        } else {
            drawOverlay();
        }
    });
    canvas.addEventListener('pointerup', event => {
        if (!isDrawing || event.button !== 0) return;
        isDrawing = false;
        updateSelection(getPoint(event));
        dragMode = null;
        if (selection.width < 3 || selection.height < 3) {
            selection = originalSelection;
            cropButton.disabled = !selection;
            pointerPoint = getPoint(event);
            instruction.textContent = selection
                ? 'Selection ready - adjust handles, move it, or use it'
                : 'Drag on the screenshot to select an area - Esc cancels';
            drawOverlay();
            return;
        }
        pointerPoint = null;
        cropButton.disabled = false;
        instruction.textContent = 'Drag handles to resize, drag inside to move, or use selection';
        canvas.style.cursor = getSelectionCursor(getPoint(event));
        drawOverlay();
    });
    canvas.addEventListener('pointercancel', () => {
        isDrawing = false;
        dragMode = null;
        selection = originalSelection;
        cropButton.disabled = !selection;
        instruction.textContent = selection
            ? 'Selection ready - adjust handles, move it, or use it'
            : 'Drag on the screenshot to select an area - Esc cancels';
        drawOverlay();
    });
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    cropButton.addEventListener('click', () => {
        const croppedImage = getSelectedImage();
        if (croppedImage) finish(croppedImage);
    });
    fullButton.addEventListener('click', () => {
        const fullCanvas = document.createElement('canvas');
        fullCanvas.width = screenshot.naturalWidth;
        fullCanvas.height = screenshot.naturalHeight;
        const fullContext = fullCanvas.getContext('2d');
        if (!fullContext) throw new Error('Could not prepare the full screenshot.');
        fullContext.drawImage(screenshot, 0, 0);
        finish(fullCanvas.toDataURL('image/png'));
    });
    cropButton.addEventListener('pointerdown', event => event.stopPropagation());
    fullButton.addEventListener('pointerdown', event => event.stopPropagation());
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    document.body.appendChild(overlay);
    drawOverlay();
}
function showFormOverlay(imageData, pageUrl) {
    if (!window.LucidFlowUrl) {
        window.hasLucidFlowInjected = false;
        console.error('LucidFlow URL helper did not load.');
        return;
    }
    const style = document.createElement('style');
    style.textContent = `
        .lf-modal, .lf-modal * { box-sizing: border-box; }
        .lf-modal {
            position: fixed; inset: 0; z-index: 2147483647; display: flex;
            align-items: center; justify-content: center; padding: 18px;
            background: rgba(15, 23, 42, .62); font: 14px/1.45 Arial, sans-serif;
            color: #172033;
        }
        .lf-card {
            position: relative; width: min(560px, 96vw); max-height: 92vh;
            overflow-y: auto; padding: 26px; border: 1px solid #e2e8f0;
            border-radius: 16px; background: #fff;
            box-shadow: 0 24px 70px rgba(15, 23, 42, .3);
        }
        .lf-header { padding-right: 32px; }
        .lf-title { margin: 0; color: #101828; font-size: 22px; }
        .lf-intro { margin: 6px 0 18px; color: #667085; }
        .lf-close {
            position: absolute; top: 16px; right: 16px; width: 34px; height: 34px;
            border: 0; border-radius: 9px; background: #f2f4f7; color: #475467;
            font-size: 22px; cursor: pointer;
        }
        .lf-preview {
            display: block; width: 100%; max-height: 170px; margin-bottom: 18px;
            border: 1px solid #e4e7ec; border-radius: 10px; background: #f8fafc;
            object-fit: contain;
        }
        .lf-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
        .lf-field { min-width: 0; }
        .lf-field-wide { grid-column: 1 / -1; }
        .lf-label { display: block; margin-bottom: 6px; color: #344054; font-weight: 600; }
        .lf-required { color: #d92d20; }
        .lf-control {
            display: block; width: 100%; min-height: 42px; padding: 10px 12px;
            border: 1px solid #d0d5dd; border-radius: 8px; background: #fff;
            color: #101828; font: inherit; outline: none;
            transition: border-color .15s, box-shadow .15s;
        }
        .lf-control:focus { border-color: #6172f3; box-shadow: 0 0 0 3px rgba(97, 114, 243, .16); }
        .lf-control[readonly] { background: #f9fafb; color: #667085; }
        textarea.lf-control { min-height: 100px; resize: vertical; }
        .lf-help { margin: 5px 0 0; color: #667085; font-size: 12px; }
        .lf-save {
            width: 100%; min-height: 44px; margin-top: 18px; border: 0;
            border-radius: 9px; background: #465fff; color: #fff;
            font: inherit; font-weight: 700; cursor: pointer;
        }
        .lf-save:hover:not(:disabled) { background: #3547df; }
        .lf-save:disabled { cursor: not-allowed; opacity: .58; }
        .lf-status { min-height: 20px; margin: 10px 0 0; color: #475467; text-align: center; }
        @media (max-width: 520px) {
            .lf-card { padding: 20px; }
            .lf-grid { grid-template-columns: 1fr; gap: 12px; }
            .lf-field-wide { grid-column: auto; }
        }
    `;
    document.head.appendChild(style);

    const modal = document.createElement('div');
    modal.className = 'lf-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'lf-title');
    modal.innerHTML = `
        <section class="lf-card">
            <button id="lf-closeBtn" class="lf-close" type="button" aria-label="Close" title="Close">&times;</button>
            <header class="lf-header">
                <h2 id="lf-title" class="lf-title">Save a finding</h2>
                <p class="lf-intro">Complete each required field. The screenshot and page URL are attached automatically.</p>
            </header>
            <img id="lf-preview" class="lf-preview" alt="Screenshot attached to this finding">
            <form id="lf-form">
                <div class="lf-field lf-field-wide" id="lf-keyRow">
                    <label class="lf-label" for="lf-apiKey">Backend key <span class="lf-required" aria-hidden="true">*</span></label>
                    <input class="lf-control" type="password" id="lf-apiKey" autocomplete="off">
                    <button id="lf-saveKey" class="lf-save" type="button">Save key on this browser</button>
                </div>
                    <div class="lf-field">
                        <label class="lf-label" for="lf-findingId">Finding ID <span class="lf-required" aria-hidden="true">*</span></label>
                        <select class="lf-control" id="lf-findingId" required aria-describedby="lf-status">
                            <option value="">Looking up open Finding IDs...</option>
                        </select>
                    </div>
                    <div class="lf-field">
                        <label class="lf-label" for="lf-pageStep">Page / Step <span class="lf-required" aria-hidden="true">*</span></label>
                        <input class="lf-control" type="number" id="lf-pageStep" min="1" step="1" value="1" required>
                    </div>
                    <div class="lf-field lf-field-wide">
                        <label class="lf-label" for="lf-url">Page URL</label>
                        <input class="lf-control" type="url" id="lf-url" readonly>
                    </div>
                    <div class="lf-field">
                        <label class="lf-label" for="lf-patternCategory">Pattern Category <span class="lf-required" aria-hidden="true">*</span></label>
                        <select class="lf-control" id="lf-patternCategory" required>
                            <option value="">Choose a pattern</option>
                            ${window.LucidFlowUrl.PATTERNS.map((name) => `<option value="${name}">${name}</option>`).join('')}
                        </select>
                    </div>
                    <div class="lf-field">
                        <label class="lf-label" for="lf-severity">Severity <span class="lf-required" aria-hidden="true">*</span></label>
                        <select class="lf-control" id="lf-severity" required>
                            <option value="">Choose severity</option>
                            ${window.LucidFlowSeverity.SEVERITY.map((name) => `<option value="${name}">${name}</option>`).join('')}
                        </select>
                    </div>
                    <div class="lf-field">
                        <label class="lf-label" for="lf-screenshotFilename">Screenshot filename</label>
                        <input class="lf-control" type="text" id="lf-screenshotFilename" readonly>
                    </div>
                    <div class="lf-field lf-field-wide">
                        <label class="lf-label" for="lf-rawObservation">Raw factual observation <span class="lf-required" aria-hidden="true">*</span></label>
                        <textarea class="lf-control" id="lf-rawObservation" rows="4" required maxlength="5000" placeholder="Describe only what is visible or what happens on the page."></textarea>
                        <p class="lf-help">Keep it factual and specific; avoid assumptions about intent.</p>
                    </div>
                </div>
                <label class="lf-help" for="lf-noPersonal" style="display:flex;gap:8px;align-items:flex-start;margin-top:14px;">
                    <input id="lf-noPersonal" type="checkbox" style="margin-top:3px;">
                    <span>No personal data, OTP or payment details are visible in this screenshot.</span>
                </label>
                <button id="lf-saveBtn" class="lf-save" type="submit" disabled>Save finding</button>
                <p id="lf-status" class="lf-status" role="status" aria-live="polite"></p>
                <footer style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;color:#667085;font-size:12px;">
                    <span id="lf-version"></span>
                    <button id="lf-diagnostics" type="button" style="border:0;background:transparent;color:#465fff;cursor:pointer;">Copy diagnostics</button>
                </footer>
            </form>
        </section>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#lf-preview').src = imageData;

    const findingIdEl = modal.querySelector('#lf-findingId');
    const urlEl = modal.querySelector('#lf-url');
    const pageStepEl = modal.querySelector('#lf-pageStep');
    const patternCategoryEl = modal.querySelector('#lf-patternCategory');
    const severityEl = modal.querySelector('#lf-severity');
    const screenshotFilenameEl = modal.querySelector('#lf-screenshotFilename');
    const rawObservationEl = modal.querySelector('#lf-rawObservation');
    const saveButton = modal.querySelector('#lf-saveBtn');
    const attestBox = modal.querySelector('#lf-noPersonal');
    const statusEl = modal.querySelector('#lf-status');
    const form = modal.querySelector('#lf-form');
    const keyRow = modal.querySelector('#lf-keyRow');
    chrome.runtime.onMessage.addListener((message) => {
        if (message && message.action === 'serverStatus') {
            statusEl.textContent = message.message;
            statusEl.style.color = '#b54708';
        }
    });
    let findingIdReady = false;
    modal.querySelector('#lf-version').textContent = 'LucidFlow Capture ' + chrome.runtime.getManifest().version;
    const refreshSave = () => {
        saveButton.disabled = !(findingIdReady && attestBox.checked);
    };
    attestBox.addEventListener('change', refreshSave);
    modal.querySelector('#lf-diagnostics').addEventListener('click', async () => {
        const response = await askBackend({ action: 'getDiagnostics' });
        const text = JSON.stringify(response.diagnostics || []);
        try {
            await navigator.clipboard.writeText(text);
            statusEl.textContent = 'Diagnostics copied.';
        } catch (error) {
            statusEl.textContent = 'Could not copy diagnostics.';
        }
    });
    urlEl.value = pageUrl;

    const askBackend = (message) => new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(message, (response) => {
            if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
            else resolve(response || {});
        });
    });

    const lookupRows = () => {
        statusEl.textContent = 'Looking up this page in the Findings Register...';
        statusEl.style.color = '#555';
        askBackend({ action: 'lookupFinding', url: pageUrl })
            .then((response) => {
                const data = response.data || {};
                if (!response.ok) throw new Error(data.error || 'Could not match this page to the Findings Register.');
                const rows = Array.isArray(data.rows) ? data.rows : [];
                findingIdEl.innerHTML = '';
                if (!rows.length) {
                    findingIdEl.disabled = true;
                    findingIdReady = false;
                    refreshSave();
                    statusEl.textContent = 'No open Finding ID for this URL';
                    statusEl.style.color = 'red';
                    return;
                }
                if (rows.length > 1) {
                    const placeholder = document.createElement('option');
                    placeholder.value = '';
                    placeholder.textContent = 'Select a Finding ID';
                    findingIdEl.appendChild(placeholder);
                }
                rows.forEach((item) => {
                    const option = document.createElement('option');
                    option.value = item.findingId;
                    option.textContent = item.findingId + ' (row ' + item.rowNumber + ')';
                    findingIdEl.appendChild(option);
                });
                findingIdEl.disabled = false;
                if (rows.length === 1) {
                    findingIdEl.value = rows[0].findingId;
                    findingIdReady = true;
                    screenshotFilenameEl.value = window.LucidFlowUrl.formatScreenshotFilename(rows[0].findingId, new Date());
                    statusEl.textContent = 'Matched row ' + rows[0].rowNumber + '. Severity is written to column H. Client review will be saved as Yes.';
                } else {
                    findingIdReady = false;
                    screenshotFilenameEl.value = '';
                    statusEl.textContent = 'Choose the Finding ID for this page.';
                }
                statusEl.style.color = '#555';
                refreshSave();
            })
            .catch((error) => {
                findingIdReady = false;
                refreshSave();
                statusEl.textContent = error.message;
                statusEl.style.color = 'red';
            });
    };

    modal.querySelector('#lf-saveKey').addEventListener('click', () => {
        const key = modal.querySelector('#lf-apiKey').value.trim();
        if (!key) return;
        askBackend({ action: 'saveApiKey', key }).then((response) => {
            if (!response.ok) return;
            keyRow.hidden = true;
            lookupRows();
        });
    });

    askBackend({ action: 'getApiKey' }).then((response) => {
        if (response.hasKey) {
            keyRow.hidden = true;
            lookupRows();
        } else {
            statusEl.textContent = 'Enter the backend key once. It stays in this browser.';
            statusEl.style.color = '#555';
        }
    });

    const closeModal = () => {
        modal.remove();
        style.remove();
        window.hasLucidFlowInjected = false;
    };
    modal.querySelector('#lf-closeBtn').addEventListener('click', closeModal);
    modal.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeModal();
    });

    findingIdEl.addEventListener('change', () => {
        findingIdReady = Boolean(findingIdEl.value);
        screenshotFilenameEl.value = findingIdEl.value
            ? window.LucidFlowUrl.formatScreenshotFilename(findingIdEl.value, new Date())
            : '';
        refreshSave();
    });

    setTimeout(() => pageStepEl.focus(), 100);

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const pageStep = Number(pageStepEl.value);
        const patternCategory = patternCategoryEl.value;
        const severity = severityEl.value;
        const rawObservation = rawObservationEl.value.trim();

        if (!findingIdReady) {
            statusEl.textContent = 'This page has not been matched to a Findings Register row.';
            statusEl.style.color = 'red';
            return;
        }
        if (!attestBox.checked) return;
        if (!patternCategory || !severity || !rawObservation || !Number.isInteger(pageStep) || pageStep < 1) {
            statusEl.textContent = 'Complete all required fields before saving.';
            statusEl.style.color = 'red';
            return;
        }

        statusEl.textContent = 'Saving to Google Sheets, then Odoo Knowledge...';
        statusEl.style.color = 'blue';
        saveButton.disabled = true;

        try {
            const response = await askBackend({
                action: 'saveFinding',
                body: {
                    findingId: findingIdEl.value,
                    pageStep,
                    patternCategory,
                    severity,
                    rawObservation,
                    url: pageUrl,
                    imageBase64: imageData
                }
            });
            const data = response.data || {};
            if (!response.ok || !data.success) throw new Error(data.error || 'Could not save this finding.');
            findingIdEl.value = data.findingId;
            screenshotFilenameEl.value = data.screenshotFilename;
            if (data.partial) {
                statusEl.textContent = data.warning;
                statusEl.style.color = '#b54708';
                return;
            }
            statusEl.textContent = `Saved ${data.findingId} to Google Sheets row ${data.row} and Odoo Knowledge.`;
            statusEl.style.color = 'green';
            setTimeout(closeModal, 4000);
        } catch (err) {
            statusEl.textContent = err.message || 'Could not save this finding.';
            statusEl.style.color = 'red';
            saveButton.disabled = false;
        }
    });
}