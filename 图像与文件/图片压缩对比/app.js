(function () {
  "use strict";

  const codecCatalog = window.ImageCodecDefs;
  const processing = window.ImageProcessing;
  if (!codecCatalog || !processing) {
    throw new Error("图片编码模块没有加载。");
  }

  const { codecs: CODECS, order: CODEC_ORDER } = codecCatalog;
  const { formatBytes, formatPercent, imageDataToCanvas, scaleImageData, canvasToBlob, quantizeImageData } = processing;

  const INPUT_TYPES = {
    "image/jpeg": { short: "JPG", ext: "jpg", mimeType: "image/jpeg" },
    "image/png": { short: "PNG", ext: "png", mimeType: "image/png" },
    "image/webp": { short: "WebP", ext: "webp", mimeType: "image/webp" },
    "image/avif": { short: "AVIF", ext: "avif", mimeType: "image/avif" }
  };
  const MIME_SHORT = {
    "image/jpeg": "JPG",
    "image/png": "PNG",
    "image/webp": "WebP",
    "image/avif": "AVIF",
    "image/jxl": "JXL",
    "image/qoi": "QOI",
    "image/wp2": "WebP v2"
  };

  const MAX_SIDE = 16384;
  const MAX_PIXELS = 56000000;
  const DEFAULT_CODEC = "mozJPEG";
  const ELEMENT_IDS = [
    "fileInput", "landingView", "editorView", "dropZone", "sampleButton", "emptyError",
    "stage", "compareFrame", "beforeCanvas", "afterCanvas", "beforeLayer", "beforeTransform", "afterTransform",
    "compareDivider", "compareKnob", "compareRange", "stageLoading", "stageLoadingText",
    "backToDropButton", "changeButton", "settingsToggle", "settingsCloseButton", "settingsBackdrop", "settingsPanel",
    "downloadOriginalButton", "originalName", "originalSize", "originalMeta", "downloadButton",
    "outputCodecLabel", "outputName", "statOutput", "statOutputFormat", "savingNumber", "savingUnit", "savingDetail",
    "liveChip", "liveText", "zoomControls", "zoomOutButton", "zoomInButton", "zoomValue", "rotateButton", "smoothingButton", "backgroundButton",
    "originalDock", "outputDock",
    "resizeToggle", "resizeFields", "resizeMethod", "resizePreset", "resizeWidth", "resizeHeight",
    "resizeAspect", "resizePremultiply", "resizeLinear",
    "paletteToggle", "paletteFields", "paletteColors", "paletteColorsNumber", "paletteColorsValue",
    "paletteDither", "paletteDitherNumber", "paletteDitherValue",
    "codecSelect", "codecOptions", "codecHint", "sizeSummary", "summaryOriginal", "summaryOutput",
    "summaryDelta", "summaryMethod", "warning", "resetButton", "toast", "dropOverlay"
  ];

  const els = {};
  const codecLoads = Object.create(null);
  let codecDefinitions = {};

  const state = {
    file: null,
    inputType: null,
    sourceWidth: 0,
    sourceHeight: 0,
    sourceImage: null,
    sourceUrl: "",
    outputBlob: null,
    outputName: "",
    outputMimeType: "",
    outputWidth: 0,
    outputHeight: 0,
    codec: DEFAULT_CODEC,
    codecOptions: {},
    advancedOpen: {},
    resize: {
      enabled: false,
      method: "lanczos3",
      preset: "1",
      width: 0,
      height: 0,
      maintainAspect: true,
      premultiply: true,
      linearRGB: true
    },
    palette: {
      enabled: false,
      colors: 256,
      dither: 1
    },
    view: {
      zoom: 100,
      fitZoom: 100,
      fitMode: true,
      panX: 0,
      panY: 0,
      rotation: 0,
      smoothing: true,
      background: true,
      split: 50
    },
    loading: false,
    encoding: false,
    encodeToken: 0,
    loadToken: 0,
    encodeTimer: 0,
    toastTimer: 0,
    dragDepth: 0,
    splitDrag: null,
    splitGeometry: { left: 0, width: 0, right: 0 },
    panDrag: null,
    resizeFallback: false
  };

  function init() {
    for (const id of ELEMENT_IDS) {
      els[id] = document.getElementById(id);
    }
    codecDefinitions = CODECS;
    buildCodecDefaults();
    populateCodecSelect();
    bindEvents();
    syncCodecUI();
    syncResizeUI();
    syncPaletteUI();
    setSplit(50);
    updateViewCSS();
    setLive("idle", "等待上传");
    resetOutputUI(false);
    setSettingsOpen(false);
    refreshActionState();
  }

  function buildCodecDefaults() {
    state.codecOptions = {};
    state.advancedOpen = {};
    for (const key of CODEC_ORDER) {
      const definition = CODECS[key];
      const values = {};
      for (const option of [...definition.options, ...definition.advanced]) {
        values[option.key] = option.default;
      }
      state.codecOptions[key] = values;
      state.advancedOpen[key] = false;
    }
  }

  function populateCodecSelect() {
    els.codecSelect.textContent = "";
    for (const key of CODEC_ORDER) {
      const option = document.createElement("option");
      option.value = key;
      option.textContent = CODECS[key].label;
      els.codecSelect.append(option);
    }
    els.codecSelect.value = state.codec;
  }

  function updateCodecSelectLabels() {
    const identityOption = Array.from(els.codecSelect.options).find((option) => option.value === "identity");
    if (identityOption) {
      identityOption.textContent = state.file
        ? `Original Image (${state.file.name})`
        : "Original Image";
    }
  }

  function bindEvents() {
    els.fileInput.addEventListener("change", () => {
      const file = els.fileInput.files && els.fileInput.files[0];
      els.fileInput.value = "";
      if (file) {
        handleFile(file);
      }
    });

    els.dropZone.addEventListener("click", () => {
      els.fileInput.click();
    });
    els.changeButton.addEventListener("click", () => {
      els.fileInput.click();
    });

    els.sampleButton.addEventListener("click", loadSample);
    els.backToDropButton.addEventListener("click", closeEditor);
    els.downloadButton.addEventListener("click", downloadOutput);
    els.resetButton.addEventListener("click", resetSettings);

    els.codecSelect.addEventListener("change", () => {
      const next = els.codecSelect.value;
      if (!CODECS[next]) {
        return;
      }
      state.codec = next;
      syncCodecUI();
      if (state.sourceImage) {
        scheduleEncode(0);
      }
    });

    els.codecOptions.addEventListener("input", onCodecOptionEvent);
    els.codecOptions.addEventListener("change", onCodecOptionEvent);

    els.resizeToggle.addEventListener("change", () => {
      state.resize.enabled = els.resizeToggle.checked;
      if (state.resize.enabled && (!state.resize.width || !state.resize.height)) {
        setResizeDimensions(state.sourceWidth, state.sourceHeight);
      }
      syncResizeUI();
      scheduleEncode(0);
    });
    els.resizeMethod.addEventListener("change", () => {
      state.resize.method = els.resizeMethod.value;
      scheduleEncode(0);
    });
    els.resizePreset.addEventListener("change", () => {
      if (els.resizePreset.value === "custom") {
        state.resize.preset = "custom";
        return;
      }
      const factor = Number(els.resizePreset.value);
      const dims = getOrientedSourceDims();
      setResizeDimensions(dims.width * factor, dims.height * factor, els.resizePreset.value);
      syncResizeUI();
      scheduleEncode(0);
    });
    els.resizeWidth.addEventListener("input", () => {
      updateResizeFromInput("width");
    });
    els.resizeHeight.addEventListener("input", () => {
      updateResizeFromInput("height");
    });
    els.resizeWidth.addEventListener("change", () => scheduleEncode(0));
    els.resizeHeight.addEventListener("change", () => scheduleEncode(0));
    els.resizeAspect.addEventListener("change", () => {
      state.resize.maintainAspect = els.resizeAspect.checked;
      if (state.resize.maintainAspect) {
        updateResizeFromInput("width");
      }
    });
    els.resizePremultiply.addEventListener("change", () => {
      state.resize.premultiply = els.resizePremultiply.checked;
      scheduleEncode(0);
    });
    els.resizeLinear.addEventListener("change", () => {
      state.resize.linearRGB = els.resizeLinear.checked;
      scheduleEncode(0);
    });

    els.paletteToggle.addEventListener("change", () => {
      state.palette.enabled = els.paletteToggle.checked;
      syncPaletteUI();
      scheduleEncode(0);
    });
    bindRangeNumberPair(els.paletteColors, els.paletteColorsNumber, els.paletteColorsValue, {
      min: 2,
      max: 256,
      step: 1,
      digits: 0,
      onValue: (value) => {
        state.palette.colors = Math.round(value);
        scheduleEncode(150);
      }
    });
    bindRangeNumberPair(els.paletteDither, els.paletteDitherNumber, els.paletteDitherValue, {
      min: 0,
      max: 1,
      step: 0.01,
      digits: 2,
      onValue: (value) => {
        state.palette.dither = value;
        scheduleEncode(150);
      }
    });

    els.zoomOutButton.addEventListener("click", () => setZoom(state.view.zoom / 1.25, 0, 0));
    els.zoomInButton.addEventListener("click", () => setZoom(state.view.zoom * 1.25, 0, 0));
    els.zoomValue.addEventListener("click", () => {
      if (state.view.fitMode || Math.abs(state.view.zoom - state.view.fitZoom) < 0.5) {
        setZoom(100, 0, 0);
      } else {
        fitView(true);
      }
    });
    els.rotateButton.addEventListener("click", rotateImage);
    els.smoothingButton.addEventListener("click", toggleSmoothing);
    els.backgroundButton.addEventListener("click", toggleBackground);

    els.compareRange.addEventListener("input", () => {
      setSplit(Number(els.compareRange.value));
    });

    els.compareFrame.addEventListener("wheel", onWheel, { passive: false });
    els.compareFrame.addEventListener("pointerdown", onCanvasPointerDown);
    els.compareFrame.addEventListener("pointermove", onCanvasPointerMove);
    els.compareFrame.addEventListener("pointerup", onCanvasPointerUp);
    els.compareFrame.addEventListener("pointercancel", onCanvasPointerUp);
    els.compareKnob.addEventListener("pointerdown", onDividerPointerDown);
    els.compareKnob.addEventListener("pointermove", onDividerPointerMove);
    els.compareKnob.addEventListener("pointerup", onDividerPointerUp);
    els.compareKnob.addEventListener("pointercancel", onDividerPointerUp);
    els.compareFrame.addEventListener("dblclick", (event) => {
      if (event.target.closest(".compare-divider")) {
        return;
      }
      if (Math.abs(state.view.zoom - 100) < 0.5) {
        fitView(true);
      } else {
        setZoom(100, 0, 0);
      }
    });

    els.settingsToggle.addEventListener("click", () => {
      const open = !els.editorView.classList.contains("is-settings-open");
      setSettingsOpen(open);
      if (open) {
        window.setTimeout(() => {
          if (els.editorView.classList.contains("is-settings-open")) {
            els.settingsCloseButton.focus({ preventScroll: true });
          }
        }, 180);
      }
    });
    els.settingsCloseButton.addEventListener("click", () => {
      setSettingsOpen(false);
      els.settingsToggle.focus({ preventScroll: true });
    });
    els.settingsBackdrop.addEventListener("click", () => {
      setSettingsOpen(false);
      els.settingsToggle.focus({ preventScroll: true });
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && els.editorView.classList.contains("is-settings-open")) {
        setSettingsOpen(false);
        els.settingsToggle.focus({ preventScroll: true });
      }
    });
    const desktopQuery = window.matchMedia("(min-width: 981px)");
    if (typeof desktopQuery.addEventListener === "function") {
      desktopQuery.addEventListener("change", (event) => {
        if (event.matches) {
          setSettingsOpen(false);
        }
      });
    }

    document.addEventListener("dragenter", onDragEnter);
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("dragleave", onDragLeave);
    document.addEventListener("drop", onDrop);
    window.addEventListener("blur", () => {
      state.dragDepth = 0;
      setDragOverlay(false);
    });

    document.addEventListener("paste", (event) => {
      const clipboard = event.clipboardData;
      if (!clipboard) {
        return;
      }
      let file = null;
      for (const item of Array.from(clipboard.items || [])) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          file = item.getAsFile();
          if (file) {
            break;
          }
        }
      }
      if (!file) {
        file = Array.from(clipboard.files || []).find((entry) => entry.type.startsWith("image/")) || null;
      }
      if (!file) {
        return;
      }
      event.preventDefault();
      handleFile(file);
    });

    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (!els.editorView.hidden && state.view.fitMode) {
          fitView(true);
        }
        refreshSplitGeometry();
      }, 100);
    });
    window.addEventListener("pagehide", releaseObjectUrls);
  }

  function onCodecOptionEvent(event) {
    const control = event.target.closest("[data-option-key]");
    if (!control) {
      return;
    }
    const definition = findOptionDefinition(state.codec, control.dataset.optionKey);
    if (!definition) {
      return;
    }
    if (event.type === "input" && definition.type !== "range") {
      return;
    }
    if (event.type === "change" && definition.type === "range" && control.type === "range") {
      return;
    }
    let value;
    if (definition.type === "toggle") {
      value = Boolean(control.checked);
    } else if (definition.type === "select") {
      value = parseSelectValue(definition, control.value);
    } else {
      if (control.value === "") {
        return;
      }
      value = clampNumber(Number(control.value), definition.min, definition.max);
      if (!Number.isFinite(value)) {
        return;
      }
    }
    state.codecOptions[state.codec][definition.key] = value;
    syncCodecFieldControl(definition, value);
    updateCodecFieldStates();
    scheduleEncode(definition.type === "range" ? 140 : 0);
  }

  function findOptionDefinition(codec, key) {
    const definition = CODECS[codec];
    return [...definition.options, ...definition.advanced].find((option) => option.key === key);
  }

  function optionDigits(definition) {
    if (typeof definition.digits === "number") {
      return definition.digits;
    }
    if (definition.step < 1) {
      return definition.step < 0.1 ? 2 : 1;
    }
    return 0;
  }

  function formatOptionValue(definition, value) {
    if (definition.type !== "range") {
      return String(value);
    }
    const digits = optionDigits(definition);
    return Number(value).toFixed(digits);
  }

  function parseSelectValue(definition, raw) {
    const options = definition.options || [];
    const numbersOnly = options.every((option) => typeof option[0] === "number");
    return numbersOnly ? Number(raw) : raw;
  }

  function renderCodecOptions() {
    els.codecOptions.textContent = "";
    const definition = CODECS[state.codec];
    for (const option of definition.options) {
      els.codecOptions.append(createOptionField(option));
    }
    if (definition.advanced.length) {
      const details = document.createElement("details");
      details.className = "advanced-settings";
      details.open = Boolean(state.advancedOpen[state.codec]);
      const summary = document.createElement("summary");
      summary.textContent = "高级设置";
      details.append(summary);
      const body = document.createElement("div");
      body.className = "advanced-body";
      for (const option of definition.advanced) {
        body.append(createOptionField(option));
      }
      details.append(body);
      details.addEventListener("toggle", () => {
        state.advancedOpen[state.codec] = details.open;
      });
      els.codecOptions.append(details);
    }
    updateCodecFieldStates();
  }

  function createOptionField(definition) {
    const value = state.codecOptions[state.codec][definition.key];
    const wrapper = document.createElement("div");
    wrapper.className = `codec-field codec-field--${definition.type}`;
    wrapper.dataset.optionField = definition.key;
    if (definition.visibleBy) {
      wrapper.dataset.visibleBy = definition.visibleBy.key;
      wrapper.dataset.visibleValue = String(definition.visibleBy.value);
    }
    if (definition.disabledBy) {
      wrapper.dataset.disabledBy = definition.disabledBy;
    }

    if (definition.type === "range") {
      wrapper.classList.add("range-field");
      const head = document.createElement("div");
      head.className = "range-head";
      const label = document.createElement("label");
      const id = `option-${state.codec}-${definition.key}`;
      label.htmlFor = id;
      label.textContent = definition.label;
      const output = document.createElement("output");
      output.textContent = formatOptionValue(definition, value);
      head.append(label, output);

      const controls = document.createElement("div");
      controls.className = "range-controls";
      const range = document.createElement("input");
      range.type = "range";
      range.id = id;
      range.min = String(definition.min);
      range.max = String(definition.max);
      range.step = String(definition.step);
      range.value = String(value);
      setRangeFill(range, value, definition.min, definition.max);
      range.dataset.optionKey = definition.key;
      range.dataset.optionKind = "range";
      range.setAttribute("aria-label", definition.label);
      const number = document.createElement("input");
      number.type = "number";
      number.min = String(definition.min);
      number.max = String(definition.max);
      number.step = String(definition.step);
      number.value = String(value);
      number.dataset.optionKey = definition.key;
      number.dataset.optionKind = "number";
      number.setAttribute("aria-label", `${definition.label}（数值）`);
      number.inputMode = "decimal";
      controls.append(range, number);
      wrapper.append(head, controls);
    } else if (definition.type === "toggle") {
      wrapper.className += " toggle-row toggle-row--small";
      const text = document.createElement("span");
      text.textContent = definition.label;
      const switchWrap = document.createElement("span");
      switchWrap.className = "switch";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = Boolean(value);
      input.dataset.optionKey = definition.key;
      input.dataset.optionKind = "toggle";
      input.setAttribute("aria-label", definition.label);
      const track = document.createElement("span");
      track.className = "switch-track";
      track.setAttribute("aria-hidden", "true");
      track.append(document.createElement("span"));
      switchWrap.append(input, track);
      wrapper.append(text, switchWrap);
    } else {
      wrapper.className += " field-row";
      const label = document.createElement("label");
      const id = `option-${state.codec}-${definition.key}`;
      label.htmlFor = id;
      label.textContent = definition.label;
      const select = document.createElement("select");
      select.id = id;
      select.dataset.optionKey = definition.key;
      select.dataset.optionKind = "select";
      for (const [optionValue, optionLabel] of definition.options) {
        const option = document.createElement("option");
        option.value = String(optionValue);
        option.textContent = optionLabel;
        select.append(option);
      }
      select.value = String(value);
      wrapper.append(label, select);
    }
    return wrapper;
  }

  function syncCodecFieldControl(definition, value) {
    const wrapper = els.codecOptions.querySelector(`[data-option-field="${definition.key}"]`);
    if (!wrapper) {
      return;
    }
    if (definition.type === "range") {
      const range = wrapper.querySelector('input[type="range"]');
      const number = wrapper.querySelector('input[type="number"]');
      const output = wrapper.querySelector("output");
      if (range) {
        if (Number(range.value) !== Number(value)) {
          range.value = String(value);
        }
        setRangeFill(range, value, definition.min, definition.max);
      }
      if (number && document.activeElement !== number) {
        number.value = String(value);
      }
      if (output) {
        output.textContent = formatOptionValue(definition, value);
      }
    } else if (definition.type === "toggle") {
      const input = wrapper.querySelector('input[type="checkbox"]');
      if (input) {
        input.checked = Boolean(value);
      }
    } else if (definition.type === "select") {
      const select = wrapper.querySelector("select");
      if (select) {
        select.value = String(value);
      }
    }
  }

  function updateCodecFieldStates() {
    const values = state.codecOptions[state.codec];
    els.codecOptions.querySelectorAll("[data-option-field]").forEach((wrapper) => {
      const key = wrapper.dataset.optionField;
      const definition = findOptionDefinition(state.codec, key);
      if (!definition) {
        return;
      }
      let visible = true;
      if (definition.visibleBy) {
        visible = values[definition.visibleBy.key] === definition.visibleBy.value;
      }
      wrapper.hidden = !visible;
      let disabled = false;
      if (definition.disabledBy) {
        disabled = Boolean(values[definition.disabledBy]);
      }
      wrapper.classList.toggle("is-disabled", disabled);
      wrapper.querySelectorAll("input,select").forEach((control) => {
        control.disabled = disabled;
      });
    });
  }

  function syncCodecUI() {
    els.codecSelect.value = state.codec;
    const definition = CODECS[state.codec];
    els.codecHint.textContent = definition.hint;
    els.outputCodecLabel.textContent = definition.label;
    els.outputCodecLabel.title = definition.label;
    renderCodecOptions();
    updateCodecSelectLabels();
  }

  function bindRangeNumberPair(range, number, output, options) {
    const update = (value, source) => {
      const normalized = clampNumber(Number(value), options.min, options.max);
      if (!Number.isFinite(normalized)) {
        return;
      }
      if (source !== range) {
        range.value = String(normalized);
      }
      setRangeFill(range, normalized, options.min, options.max);
      if (source !== number) {
        number.value = String(normalized);
      }
      output.textContent = Number(normalized).toFixed(options.digits);
      options.onValue(normalized);
    };
    range.addEventListener("input", () => update(range.value, range));
    range.addEventListener("change", () => update(range.value, range));
    number.addEventListener("change", () => {
      if (number.value !== "") {
        update(number.value, number);
      }
    });
  }

  function syncPaletteUI() {
    els.paletteFields.hidden = !state.palette.enabled;
    els.paletteToggle.checked = state.palette.enabled;
    els.paletteColors.value = String(state.palette.colors);
    setRangeFill(els.paletteColors, state.palette.colors, 2, 256);
    els.paletteColorsNumber.value = String(state.palette.colors);
    els.paletteColorsValue.textContent = String(state.palette.colors);
    els.paletteDither.value = String(state.palette.dither);
    setRangeFill(els.paletteDither, state.palette.dither, 0, 1);
    els.paletteDitherNumber.value = String(state.palette.dither);
    els.paletteDitherValue.textContent = Number(state.palette.dither).toFixed(2);
  }

  function syncResizeUI() {
    if (!state.resize.width || !state.resize.height) {
      state.resize.width = state.sourceWidth;
      state.resize.height = state.sourceHeight;
    }
    els.resizeToggle.checked = state.resize.enabled;
    els.resizeFields.hidden = !state.resize.enabled;
    els.resizeMethod.value = state.resize.method;
    els.resizePreset.value = state.resize.preset;
    els.resizeWidth.value = String(state.resize.width);
    els.resizeHeight.value = String(state.resize.height);
    els.resizeAspect.checked = state.resize.maintainAspect;
    els.resizePremultiply.checked = state.resize.premultiply;
    els.resizeLinear.checked = state.resize.linearRGB;
  }

  function updateResizeFromInput(which) {
    const dims = getOrientedSourceDims();
    if (which === "width") {
      if (els.resizeWidth.value === "") {
        return;
      }
      const width = clampNumber(Number(els.resizeWidth.value), 1, MAX_SIDE);
      state.resize.width = Math.round(width);
      if (state.resize.maintainAspect) {
        state.resize.height = Math.max(1, Math.round(state.resize.width * (dims.height / dims.width)));
        els.resizeHeight.value = String(state.resize.height);
      }
    } else {
      if (els.resizeHeight.value === "") {
        return;
      }
      const height = clampNumber(Number(els.resizeHeight.value), 1, MAX_SIDE);
      state.resize.height = Math.round(height);
      if (state.resize.maintainAspect) {
        state.resize.width = Math.max(1, Math.round(state.resize.height * (dims.width / dims.height)));
        els.resizeWidth.value = String(state.resize.width);
      }
    }
    state.resize.preset = "custom";
    els.resizePreset.value = "custom";
    els.resizeWidth.value = String(state.resize.width);
    els.resizeHeight.value = String(state.resize.height);
    scheduleEncode(260);
  }

  function setResizeDimensions(width, height, preset) {
    state.resize.width = clamp(Math.round(Number(width) || state.sourceWidth), 1, MAX_SIDE);
    state.resize.height = clamp(Math.round(Number(height) || state.sourceHeight), 1, MAX_SIDE);
    if (preset) {
      state.resize.preset = preset;
    } else {
      state.resize.preset = snapResizePreset(state.resize.width, state.resize.height);
    }
  }

  function snapResizePreset(width, height) {
    const dims = getOrientedSourceDims();
    if (!dims.width || !dims.height) {
      return "1";
    }
    if (Math.abs(width / dims.width - height / dims.height) > 0.001) {
      return "custom";
    }
    const ratio = width / dims.width;
    const known = [0.25, 1 / 3, 0.5, 1, 2, 3, 4];
    const labels = ["0.25", "0.3333", "0.5", "1", "2", "3", "4"];
    for (let index = 0; index < known.length; index += 1) {
      if (Math.abs(ratio - known[index]) < 0.002) {
        return labels[index];
      }
    }
    return "custom";
  }

  function getOrientedSourceDims() {
    if (state.view.rotation % 180 === 0) {
      return { width: state.sourceWidth, height: state.sourceHeight };
    }
    return { width: state.sourceHeight, height: state.sourceWidth };
  }

  function setLive(kind, text) {
    if (!els.liveChip) {
      return;
    }
    els.liveChip.dataset.state = kind;
    els.liveText.textContent = text;
  }

  function refreshActionState() {
    const ready = Boolean(state.outputBlob && !state.encoding && !state.loading);
    els.downloadButton.disabled = !ready;
    els.downloadButton.setAttribute("aria-busy", state.encoding ? "true" : "false");
    const title = state.encoding
      ? "正在编码，完成后可下载"
      : ready
        ? `下载 ${state.outputName || "压缩图片"}`
        : "等待压缩完成";
    els.downloadButton.title = title;
    els.downloadButton.setAttribute("aria-label", `${title}，下载按钮${ready ? "可用" : "暂不可用"}`);
    els.outputDock?.classList.toggle("is-busy", state.encoding);
    els.outputDock?.classList.toggle("is-ready", ready);
  }

  function setStageLoading(visible, message) {
    state.loading = Boolean(visible);
    els.stageLoading.hidden = !state.loading;
    if (message) {
      els.stageLoadingText.textContent = message;
    }
    refreshActionState();
  }

  function resetOutputUI(hasSource) {
    const definition = CODECS[state.codec];
    els.outputCodecLabel.textContent = definition.label;
    els.outputCodecLabel.title = definition.label;
    els.outputName.textContent = hasSource ? "正在生成…" : "等待生成";
    els.outputName.title = hasSource ? "正在生成…" : "等待生成";
    els.statOutput.textContent = "—";
    els.statOutputFormat.textContent = hasSource ? "生成中" : "等待生成";
    els.savingNumber.textContent = "—";
    els.savingUnit.textContent = "";
    els.savingDetail.textContent = "";
    els.summaryOriginal.textContent = state.file ? formatBytes(state.file.size) : "—";
    els.summaryOutput.textContent = "—";
    els.summaryDelta.textContent = "—";
    els.summaryMethod.textContent = hasSource ? "正在处理" : "—";
    els.warning.hidden = true;
    els.warning.textContent = "";
    els.warning.classList.remove("is-info");
    els.outputDock.classList.remove("is-larger");
    if (hasSource) {
      setLive("busy", "正在生成");
    } else {
      setLive("idle", "等待上传");
    }
    refreshActionState();
  }

  async function handleFile(file) {
    if (!file || typeof file.slice !== "function") {
      return;
    }
    const loadId = state.loadToken + 1;
    state.loadToken = loadId;
    cancelScheduledEncode();
    state.encodeToken += 1;
    setSettingsOpen(false);
    els.emptyError.hidden = true;

    if (!file.size) {
      rejectFile("这个文件是空的，换一张图片试试。");
      return;
    }

    let inputType = null;
    try {
      inputType = await sniffType(file);
    } catch (error) {
      inputType = null;
    }
    if (loadId !== state.loadToken) {
      return;
    }
    if (!inputType) {
      rejectFile("只支持 JPG、PNG、WebP、AVIF 静态图片，换一张试试。");
      return;
    }
    if (inputType === "image/gif") {
      rejectFile("暂不支持 GIF 动图。请先另存为静态 JPG、PNG、WebP 或 AVIF。");
      return;
    }
    if (!INPUT_TYPES[inputType]) {
      rejectFile("只支持 JPG、PNG、WebP、AVIF 静态图片，换一张试试。");
      return;
    }
    let animated = false;
    try {
      animated = await isAnimatedFile(file, inputType);
    } catch (error) {
      animated = false;
    }
    if (loadId !== state.loadToken) {
      return;
    }
    if (animated) {
      rejectFile("暂不支持 APNG、动态 WebP 或动态 AVIF，请先导出为静态图片。");
      return;
    }

    setStageLoading(true, "正在读取图片…");
    setLive("busy", "正在读取…");
    let sourceUrl = "";
    try {
      sourceUrl = URL.createObjectURL(file);
      const image = await decodeImage(sourceUrl);
      if (loadId !== state.loadToken) {
        URL.revokeObjectURL(sourceUrl);
        return;
      }
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      if (!width || !height) {
        throw new Error("这张图片没有有效尺寸，换一张试试。");
      }
      if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
        throw new Error(`图片尺寸 ${width} × ${height} 超过浏览器处理上限（单边 ${MAX_SIDE} 像素、总计 ${MAX_PIXELS / 10000} 万像素）。请先缩小后再试。`);
      }

      const oldSourceUrl = state.sourceUrl;
      if (oldSourceUrl) {
        URL.revokeObjectURL(oldSourceUrl);
      }

      state.file = file;
      state.inputType = inputType;
      state.sourceWidth = width;
      state.sourceHeight = height;
      state.sourceImage = image;
      state.sourceUrl = sourceUrl;
      state.outputBlob = null;
      state.outputName = "";
      state.outputMimeType = "";
      state.outputWidth = 0;
      state.outputHeight = 0;
      state.view.rotation = 0;
      state.view.split = 50;
      state.view.fitMode = true;
      state.view.panX = 0;
      state.view.panY = 0;
      state.view.smoothing = true;
      state.view.background = true;
      state.resizeFallback = false;
      state.resize.enabled = false;
      state.resize.method = "lanczos3";
      state.resize.preset = "1";
      state.resize.width = width;
      state.resize.height = height;
      state.resize.maintainAspect = true;
      state.resize.premultiply = true;
      state.resize.linearRGB = true;
      state.palette.enabled = false;
      state.palette.colors = 256;
      state.palette.dither = 1;

      setStageLoading(false);
      showEditorView();
      updateSourceUI();
      updateCodecSelectLabels();
      syncResizeUI();
      syncPaletteUI();
      renderBeforePreview();
      setSplit(50);
      updateSmoothingUI();
      updateBackgroundUI();
      updateViewCSS();
      fitView(true);
      resetOutputUI(true);
      setLive("busy", "正在生成");
      scheduleEncode(0);
    } catch (error) {
      if (sourceUrl) {
        URL.revokeObjectURL(sourceUrl);
      }
      if (loadId !== state.loadToken) {
        return;
      }
      setStageLoading(false);
      rejectFile(error && error.message ? error.message : "图片读取失败，请换一张试试。");
    }
  }

  function updateSourceUI() {
    const info = INPUT_TYPES[state.inputType] || { short: "图片" };
    els.originalName.textContent = state.file ? state.file.name : "等待选择图片";
    els.originalName.title = state.file ? state.file.name : "等待选择图片";
    els.originalSize.textContent = state.file ? formatBytes(state.file.size) : "—";
    els.originalMeta.textContent = state.file
      ? `${info.short} · ${state.sourceWidth} × ${state.sourceHeight}`
      : "—";
    els.summaryOriginal.textContent = state.file ? formatBytes(state.file.size) : "—";
    els.summaryMethod.textContent = "—";
    if (state.file && state.sourceUrl) {
      els.downloadOriginalButton.href = state.sourceUrl;
      els.downloadOriginalButton.download = state.file.name || "original";
      els.downloadOriginalButton.title = `下载原图 ${state.file.name || ""}`;
      els.downloadOriginalButton.setAttribute("aria-label", `下载原图 ${state.file.name || ""}`);
      els.downloadOriginalButton.removeAttribute("aria-disabled");
    } else {
      els.downloadOriginalButton.href = "#";
      els.downloadOriginalButton.setAttribute("aria-disabled", "true");
    }
  }

  function rejectFile(message) {
    if (state.file) {
      showToast(message, "error");
      return;
    }
    els.emptyError.textContent = message;
    els.emptyError.hidden = false;
    setLive("idle", "等待上传");
  }

  function decodeImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = "async";
      image.onload = () => {
        if (typeof image.decode === "function") {
          image.decode().then(
            () => resolve(image),
            () => reject(new Error("这张图片无法解码，请确认文件没有损坏。"))
          );
        } else {
          resolve(image);
        }
      };
      image.onerror = () => reject(new Error("这张图片无法解码，请确认文件没有损坏，或换一张试试。"));
      image.src = url;
    });
  }

  async function sniffType(file) {
    let bytes;
    try {
      bytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    } catch (error) {
      return null;
    }
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "image/jpeg";
    }
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
    ) {
      return "image/png";
    }
    if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
      return "image/webp";
    }
    if (bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp") {
      const brand = ascii(bytes, 8, 12);
      if (brand === "avif" || brand === "avis") {
        return "image/avif";
      }
    }
    if (bytes.length >= 6) {
      const header = ascii(bytes, 0, 6);
      if (header === "GIF87a" || header === "GIF89a") {
        return "image/gif";
      }
    }
    return null;
  }

  function ascii(bytes, start, end) {
    let result = "";
    for (let index = start; index < end; index += 1) {
      result += String.fromCharCode(bytes[index]);
    }
    return result;
  }

  function readUint32BE(bytes, offset) {
    return bytes[offset] * 0x1000000 + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3];
  }

  function readUint32LE(bytes, offset) {
    return bytes[offset] + (bytes[offset + 1] << 8) + (bytes[offset + 2] << 16) + bytes[offset + 3] * 0x1000000;
  }

  async function isAnimatedFile(file, type) {
    if (type === "image/gif") {
      return true;
    }
    const headLength = Math.min(file.size, 2 * 1024 * 1024);
    if (headLength <= 0) {
      return false;
    }
    const bytes = new Uint8Array(await file.slice(0, headLength).arrayBuffer());
    if (type === "image/avif") {
      return bytes.length >= 12 && ascii(bytes, 8, 12) === "avis";
    }
    if (type === "image/png") {
      let offset = 8;
      while (offset + 12 <= bytes.length) {
        const length = readUint32BE(bytes, offset);
        const name = ascii(bytes, offset + 4, offset + 8);
        if (name === "acTL") {
          return true;
        }
        if (name === "IDAT" || name === "IEND") {
          break;
        }
        const nextOffset = offset + 12 + length;
        if (nextOffset <= offset || nextOffset > bytes.length) {
          break;
        }
        offset = nextOffset;
      }
    }
    if (type === "image/webp") {
      let offset = 12;
      while (offset + 8 <= bytes.length) {
        const name = ascii(bytes, offset, offset + 4);
        const length = readUint32LE(bytes, offset + 4);
        if (name === "ANIM" || name === "ANMF") {
          return true;
        }
        const nextOffset = offset + 8 + length + (length & 1);
        if (nextOffset <= offset || nextOffset > bytes.length) {
          break;
        }
        offset = nextOffset;
      }
    }
    return false;
  }

  function showEditorView() {
    els.landingView.hidden = true;
    els.editorView.hidden = false;
    document.body.classList.remove("is-landing");
    document.body.classList.add("is-editing");
    setSettingsOpen(false);
    window.scrollTo(0, 0);
  }

  function showLandingView() {
    els.editorView.hidden = true;
    els.landingView.hidden = false;
    document.body.classList.remove("is-editing");
    document.body.classList.add("is-landing");
    window.scrollTo(0, 0);
  }

  function closeEditor() {
    state.loadToken += 1;
    state.encodeToken += 1;
    cancelScheduledEncode();
    setStageLoading(false);
    setSettingsOpen(false);
    releaseObjectUrls();

    state.file = null;
    state.inputType = null;
    state.sourceWidth = 0;
    state.sourceHeight = 0;
    state.sourceImage = null;
    state.sourceUrl = "";
    state.outputBlob = null;
    state.outputName = "";
    state.outputMimeType = "";
    state.outputWidth = 0;
    state.outputHeight = 0;
    state.codec = DEFAULT_CODEC;
    buildCodecDefaults();
    state.resize.enabled = false;
    state.palette.enabled = false;
    state.view.rotation = 0;
    state.view.split = 50;
    state.view.fitMode = true;
    state.view.panX = 0;
    state.view.panY = 0;

    els.beforeCanvas.width = 0;
    els.beforeCanvas.height = 0;
    els.afterCanvas.width = 0;
    els.afterCanvas.height = 0;
    els.originalName.textContent = "等待选择图片";
    els.originalSize.textContent = "—";
    els.originalMeta.textContent = "—";
    els.downloadOriginalButton.href = "#";
    els.downloadOriginalButton.setAttribute("aria-disabled", "true");
    els.warning.hidden = true;
    els.emptyError.hidden = true;
    syncCodecUI();
    syncResizeUI();
    syncPaletteUI();
    resetOutputUI(false);
    setSplit(50);
    showLandingView();
    els.dropZone.focus({ preventScroll: true });
    refreshActionState();
  }

  function releaseObjectUrls() {
    if (state.sourceUrl) {
      URL.revokeObjectURL(state.sourceUrl);
      state.sourceUrl = "";
    }
  }

  function nextFrame() {
    return new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
  }

  function renderBeforePreview() {
    if (!state.sourceImage) {
      return;
    }
    const dims = getOrientedSourceDims();
    const canvas = els.beforeCanvas;
    canvas.width = dims.width;
    canvas.height = dims.height;
    const context = canvas.getContext("2d");
    if (!context) {
      return;
    }
    context.clearRect(0, 0, dims.width, dims.height);
    context.save();
    context.translate(dims.width / 2, dims.height / 2);
    context.rotate((state.view.rotation * Math.PI) / 180);
    context.drawImage(state.sourceImage, -state.sourceWidth / 2, -state.sourceHeight / 2);
    context.restore();
  }

  function getSourceImageData() {
    const dims = getOrientedSourceDims();
    if (els.beforeCanvas.width !== dims.width || els.beforeCanvas.height !== dims.height) {
      renderBeforePreview();
    }
    const context = els.beforeCanvas.getContext("2d", { willReadFrequently: true });
    return context.getImageData(0, 0, dims.width, dims.height);
  }

  function drawImageDataToCanvas(canvas, imageData) {
    canvas.width = imageData.width;
    canvas.height = imageData.height;
    const context = canvas.getContext("2d");
    context.putImageData(imageData, 0, 0);
  }

  function drawBitmapToCanvas(canvas, bitmap) {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0);
  }

  function fitView(force) {
    if (!state.sourceImage) {
      return;
    }
    const frame = els.compareFrame;
    const width = frame.clientWidth;
    const height = frame.clientHeight;
    if (!width || !height) {
      return;
    }
    const dims = getOrientedSourceDims();
    // 与 Squoosh 一致：图片铺满整个画布（cover），不留黑边，允许放大超过 100%
    const scale = Math.max(width / dims.width, height / dims.height);
    state.view.fitZoom = clamp(scale * 100, 1, 1000);
    if (force || state.view.fitMode) {
      state.view.zoom = state.view.fitZoom;
      state.view.panX = 0;
      state.view.panY = 0;
      state.view.fitMode = true;
    }
    updateViewCSS();
  }

  function updateViewCSS() {
    const frame = els.compareFrame;
    frame.style.setProperty("--zoom", String(state.view.zoom / 100));
    frame.style.setProperty("--pan-x", `${state.view.panX}px`);
    frame.style.setProperty("--pan-y", `${state.view.panY}px`);
    refreshSplitGeometry();
    els.zoomValue.textContent = `${Math.round(state.view.zoom)}%`;
    els.zoomValue.title = state.view.fitMode || Math.abs(state.view.zoom - state.view.fitZoom) < 0.5
      ? "当前适合窗口，点击恢复 100%"
      : "点击恢复适合窗口";
    frame.classList.toggle("is-pixelated", !state.view.smoothing);
    frame.classList.toggle("has-checker", state.view.background);
  }

  function setZoom(percent, anchorX, anchorY) {
    const next = clamp(Number(percent) || 1, 1, 1000);
    const old = state.view.zoom;
    if (Math.abs(next - old) < 0.001) {
      return;
    }
    const ratio = next / old;
    state.view.panX = (anchorX || 0) - ((anchorX || 0) - state.view.panX) * ratio;
    state.view.panY = (anchorY || 0) - ((anchorY || 0) - state.view.panY) * ratio;
    state.view.zoom = next;
    state.view.fitMode = false;
    updateViewCSS();
  }

  function onWheel(event) {
    if (els.editorView.hidden || event.target.closest(".settings-panel")) {
      return;
    }
    event.preventDefault();
    const rect = els.compareFrame.getBoundingClientRect();
    const anchorX = event.clientX - rect.left - rect.width / 2;
    const anchorY = event.clientY - rect.top - rect.height / 2;
    const factor = Math.exp(-event.deltaY * 0.0015);
    setZoom(state.view.zoom * factor, anchorX, anchorY);
  }

  function onCanvasPointerDown(event) {
    if (event.target.closest(".compare-divider") || event.target.closest(".settings-panel")) {
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    event.preventDefault();
    state.panDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      panX: state.view.panX,
      panY: state.view.panY
    };
    els.compareFrame.setPointerCapture(event.pointerId);
    els.compareFrame.classList.add("is-panning");
  }

  function onCanvasPointerMove(event) {
    if (!state.panDrag || state.panDrag.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    state.view.panX = state.panDrag.panX + (event.clientX - state.panDrag.startX);
    state.view.panY = state.panDrag.panY + (event.clientY - state.panDrag.startY);
    state.view.fitMode = false;
    updateViewCSS();
  }

  function onCanvasPointerUp(event) {
    if (!state.panDrag || state.panDrag.pointerId !== event.pointerId) {
      return;
    }
    state.panDrag = null;
    els.compareFrame.classList.remove("is-panning");
  }

  function onDividerPointerDown(event) {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    refreshSplitGeometry();
    state.splitDrag = {
      pointerId: event.pointerId,
      rect: els.compareFrame.getBoundingClientRect()
    };
    els.compareKnob.setPointerCapture(event.pointerId);
    setSplit(((event.clientX - state.splitDrag.rect.left) / state.splitDrag.rect.width) * 100, true);
  }

  function onDividerPointerMove(event) {
    if (!state.splitDrag || state.splitDrag.pointerId !== event.pointerId || !state.splitDrag.rect) {
      return;
    }
    event.preventDefault();
    const rect = state.splitDrag.rect;
    const width = rect.width;
    if (!width) {
      return;
    }
    const split = clamp(((event.clientX - rect.left) / width) * 100, 0, 100);
    state.view.split = Math.round(split);
    applySplitPixels(split * width / 100, false);
  }

  function onDividerPointerUp(event) {
    if (!state.splitDrag || state.splitDrag.pointerId !== event.pointerId) {
      return;
    }
    state.splitDrag = null;
    setSplit(state.view.split);
  }

  function refreshSplitGeometry() {
    const rect = els.compareFrame.getBoundingClientRect();
    state.splitGeometry = { left: rect.left, width: rect.width, right: rect.right };
    applySplitPixels((state.view.split / 100) * (rect.width || 0), false);
  }

  function applySplitPixels(pixels, keepPercent) {
    const frame = els.compareFrame;
    const maxWidth = state.splitGeometry ? state.splitGeometry.width : (frame.clientWidth || 0);
    const clamped = clamp(Math.round(Number(pixels) || 0), 0, maxWidth || 0);
    frame.style.setProperty("--split-px", `${clamped}px`);
    if (!keepPercent && state.splitGeometry && state.splitGeometry.width) {
      state.view.split = clamp((clamped / state.splitGeometry.width) * 100, 0, 100);
    }
    const percent = Math.round(state.view.split);
    if (document.activeElement !== els.compareRange) {
      els.compareRange.value = String(percent);
    }
  }

  function setSplit(value) {
    const split = clamp(Math.round(Number(value) || 0), 0, 100);
    state.view.split = split;
    refreshSplitGeometry();
    els.compareRange.value = String(split);
    els.compareRange.setAttribute("aria-valuetext", `原图显示 ${split}%，压缩结果显示 ${100 - split}%`);
  }

  function rotateImage() {
    if (!state.sourceImage) {
      return;
    }
    const oldDims = getOrientedSourceDims();
    state.view.rotation = (state.view.rotation + 90) % 360;
    const newDims = getOrientedSourceDims();
    if (state.resize.enabled) {
      if (state.resize.maintainAspect) {
        state.resize.height = Math.max(1, Math.round(state.resize.width * (newDims.height / newDims.width)));
      }
    } else {
      state.resize.width = newDims.width;
      state.resize.height = newDims.height;
    }
    renderBeforePreview();
    syncResizeUI();
    if (state.view.fitMode) {
      fitView(true);
    }
    scheduleEncode(0);
  }

  function toggleSmoothing() {
    state.view.smoothing = !state.view.smoothing;
    updateSmoothingUI();
    updateViewCSS();
  }

  function updateSmoothingUI() {
    els.smoothingButton.classList.toggle("is-on", state.view.smoothing);
    els.smoothingButton.setAttribute("aria-pressed", String(state.view.smoothing));
    els.smoothingButton.title = state.view.smoothing
      ? "平滑显示已开启，点击切换像素化"
      : "像素化显示已开启，点击切换平滑";
  }

  function toggleBackground() {
    state.view.background = !state.view.background;
    updateBackgroundUI();
    updateViewCSS();
  }

  function updateBackgroundUI() {
    els.backgroundButton.classList.toggle("is-on", state.view.background);
    els.backgroundButton.setAttribute("aria-pressed", String(state.view.background));
    els.backgroundButton.title = state.view.background
      ? "背景已开启，点击隐藏"
      : "背景已隐藏，点击显示";
  }

  function cancelScheduledEncode() {
    if (state.encodeTimer) {
      window.clearTimeout(state.encodeTimer);
      state.encodeTimer = 0;
    }
  }

  function scheduleEncode(delay) {
    if (!state.sourceImage) {
      return;
    }
    cancelScheduledEncode();
    state.encodeTimer = window.setTimeout(() => {
      state.encodeTimer = 0;
      runEncode();
    }, typeof delay === "number" ? delay : 120);
  }

  async function runEncode() {
    cancelScheduledEncode();
    if (!state.sourceImage || state.loading) {
      return;
    }
    const token = state.encodeToken + 1;
    state.encodeToken = token;
    state.encoding = true;
    refreshActionState();
    setLive("busy", "正在准备…");
    els.outputDock.classList.add("is-busy");
    els.warning.hidden = true;
    els.warning.classList.remove("is-info");

    try {
      await nextFrame();
      if (token !== state.encodeToken) {
        return;
      }
      const sourceData = getSourceImageData();
      if (state.resize.enabled) {
        setLive("busy", "正在调整尺寸…");
      }
      const processed = await applyEdits(sourceData, token);
      if (token !== state.encodeToken) {
        return;
      }
      setLive("busy", "正在编码…");
      const encoded = await encodeProcessed(processed, token);
      if (token !== state.encodeToken) {
        return;
      }
      setLive("busy", "正在生成预览…");
      const preview = await createOutputPreview(encoded, processed);
      if (token !== state.encodeToken) {
        return;
      }
      drawOutputPreview(preview);
      state.outputBlob = encoded.blob;
      state.outputName = encoded.fileName;
      state.outputMimeType = encoded.mimeType;
      state.outputWidth = encoded.width;
      state.outputHeight = encoded.height;
      state.encoding = false;
      updateOutputUI(encoded, processed, preview);
      setLive("ready", "已生成");
    } catch (error) {
      if (token !== state.encodeToken) {
        return;
      }
      console.error(error);
      state.encoding = false;
      markEncodeFailure(error && error.message ? error.message : "编码失败，请调整设置后重试。");
    } finally {
      if (token === state.encodeToken) {
        state.encoding = false;
        refreshActionState();
      }
    }
  }

  async function applyEdits(sourceData, token) {
    let imageData = sourceData;
    if (state.resize.enabled) {
      const width = clamp(Math.round(state.resize.width || imageData.width), 1, MAX_SIDE);
      const height = clamp(Math.round(state.resize.height || imageData.height), 1, MAX_SIDE);
      if (!width || !height) {
        throw new Error("调整尺寸的宽度和高度必须大于 0。");
      }
      if (width * height > MAX_PIXELS) {
        throw new Error("目标尺寸过大，请把宽度或高度调小。");
      }
      if (width !== imageData.width || height !== imageData.height) {
        if (state.resize.method.startsWith("browser-")) {
          imageData = scaleImageData(imageData, width, height, state.resize.method);
        } else {
          setLive("busy", "正在加载尺寸调整模块…");
          const resizeCodec = await ensureCodecBundle("resize", "尺寸调整", token);
          if (token !== state.encodeToken) {
            return imageData;
          }
          try {
            imageData = await resizeCodec.resize(imageData, {
              width,
              height,
              method: state.resize.method,
              fitMethod: "stretch",
              premultiply: state.resize.premultiply,
              linearRGB: state.resize.linearRGB
            });
            state.resizeFallback = false;
          } catch (error) {
            imageData = scaleImageData(imageData, width, height, "browser-high");
            state.resizeFallback = true;
          }
        }
      }
    }
    if (token !== state.encodeToken) {
      return imageData;
    }
    if (state.palette.enabled) {
      setLive("busy", "正在减少颜色…");
      await nextFrame();
      imageData = quantizeImageData(imageData, state.palette.colors, state.palette.dither);
    }
    return imageData;
  }

  async function encodeProcessed(processed, token) {
    const definition = CODECS[state.codec];
    const untouched = !state.resize.enabled && !state.palette.enabled && state.view.rotation === 0;
    const baseName = buildBaseName();

    if (state.codec === "identity" && untouched) {
      return {
        blob: state.file,
        mimeType: state.inputType,
        width: state.sourceWidth,
        height: state.sourceHeight,
        fileName: buildOutputName(baseName, INPUT_TYPES[state.inputType].ext),
        codecLabel: definition.label,
        passthrough: true
      };
    }

    if (state.codec === "identity") {
      return encodeIdentityEdited(processed, baseName, token);
    }
    if (state.codec === "browserJPEG") {
      const options = state.codecOptions.browserJPEG;
      const canvas = imageDataToCanvas(processed, true);
      const blob = await canvasToBlob(canvas, "image/jpeg", clamp(Number(options.quality), 0, 1));
      clearCanvas(canvas);
      return {
        blob,
        mimeType: "image/jpeg",
        width: processed.width,
        height: processed.height,
        fileName: buildOutputName(baseName, "jpg"),
        codecLabel: definition.label
      };
    }
    if (state.codec === "browserPNG") {
      const canvas = imageDataToCanvas(processed, false);
      const blob = await canvasToBlob(canvas, "image/png");
      clearCanvas(canvas);
      return {
        blob,
        mimeType: "image/png",
        width: processed.width,
        height: processed.height,
        fileName: buildOutputName(baseName, "png"),
        codecLabel: definition.label
      };
    }

    setLive("busy", "正在加载编码器…");
    const module = await ensureCodecBundle(definition.bundle, definition.short, token);
    if (token !== state.encodeToken) {
      throw new Error("编码已取消。");
    }
    const options = buildCodecEncodeOptions(state.codec);
    let encodeData = processed;
    if (state.codec === "mozJPEG") {
      const canvas = imageDataToCanvas(processed, true);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      encodeData = context.getImageData(0, 0, processed.width, processed.height);
      clearCanvas(canvas);
    }
    setLive("busy", `正在使用 ${definition.short} 编码…`);
    await nextFrame();
    const result = await module.encode(encodeData, options);
    if (token !== state.encodeToken) {
      throw new Error("编码已取消。");
    }
    const mimeType = result.mimeType || definition.mimeType;
    const extension = result.extension || definition.extension;
    const blob = new Blob([result.data], { type: mimeType });
    if (!blob.size) {
      throw new Error("编码结果为空，请重试。");
    }
    return {
      blob,
      mimeType,
      width: processed.width,
      height: processed.height,
      fileName: buildOutputName(baseName, extension),
      codecLabel: definition.label
    };
  }

  async function encodeIdentityEdited(processed, baseName, token) {
    const type = state.inputType;
    if (type === "image/jpeg") {
      const canvas = imageDataToCanvas(processed, true);
      const blob = await canvasToBlob(canvas, "image/jpeg", 0.92);
      clearCanvas(canvas);
      return { blob, mimeType: "image/jpeg", width: processed.width, height: processed.height, fileName: buildOutputName(baseName, "jpg"), codecLabel: CODECS.identity.label };
    }
    if (type === "image/png") {
      const canvas = imageDataToCanvas(processed, false);
      const blob = await canvasToBlob(canvas, "image/png");
      clearCanvas(canvas);
      return { blob, mimeType: "image/png", width: processed.width, height: processed.height, fileName: buildOutputName(baseName, "png"), codecLabel: CODECS.identity.label };
    }
    if (type === "image/webp") {
      const canvas = imageDataToCanvas(processed, false);
      const blob = await canvasToBlob(canvas, "image/webp", 0.92);
      clearCanvas(canvas);
      if (blob.type === "image/webp") {
        return { blob, mimeType: "image/webp", width: processed.width, height: processed.height, fileName: buildOutputName(baseName, "webp"), codecLabel: CODECS.identity.label };
      }
      throw new Error("当前浏览器无法重新编码 WebP，请改用 WebP 编码器或 Browser PNG。");
    }
    if (type === "image/avif") {
      const module = await ensureCodecBundle("avif", "AVIF", token);
      const result = await module.encode(processed, { quality: 80, speed: 6 });
      return {
        blob: new Blob([result.data], { type: "image/avif" }),
        mimeType: "image/avif",
        width: processed.width,
        height: processed.height,
        fileName: buildOutputName(baseName, "avif"),
        codecLabel: CODECS.identity.label
      };
    }
    throw new Error("当前格式无法按原格式重新编码，请选择其他编码方式。");
  }

  function buildCodecEncodeOptions(codec) {
    const values = { ...state.codecOptions[codec] };
    if (codec === "avif") {
      return {
        quality: values.lossless ? 100 : values.quality / 1,
        lossless: Boolean(values.lossless),
        speed: 10 - Number(values.effort),
        denoiseLevel: Number(values.denoiseLevel),
        sharpness: Number(values.sharpness),
        subsample: Number(values.subsample),
        chromaDeltaQ: Boolean(values.chromaDeltaQ),
        enableSharpYUV: Boolean(values.enableSharpYUV),
        bitDepth: 8,
        qualityAlpha: -1
      };
    }
    if (codec === "jxl") {
      return {
        effort: Number(values.effort),
        quality: Number(values.quality),
        progressive: Boolean(values.progressive),
        epf: values.autoEdgeFilter ? -1 : 0,
        lossyPalette: false,
        decodingSpeedTier: Number(values.decodingSpeedTier),
        photonNoiseIso: Number(values.photonNoiseIso),
        lossyModular: Boolean(values.lossyModular),
        lossless: Boolean(values.lossless)
      };
    }
    if (codec === "mozJPEG") {
      return { ...values };
    }
    if (codec === "oxiPNG") {
      return {
        level: Number(values.level),
        interlace: Boolean(values.interlace),
        optimiseAlpha: false
      };
    }
    if (codec === "webP") {
      return {
        ...values,
        lossless: values.lossless ? 1 : 0,
        method: Number(values.method),
        alpha_compression: values.alpha_compression ? 1 : 0,
        filter_type: values.filter_type ? 1 : 0,
        use_sharp_yuv: values.use_sharp_yuv ? 1 : 0,
        exact: values.exact ? 1 : 0,
        preprocessing: Number(values.preprocessing),
        quality: Number(values.quality),
        alpha_quality: Number(values.alpha_quality),
        alpha_filtering: Number(values.alpha_filtering),
        filter_strength: Number(values.filter_strength),
        filter_sharpness: Number(values.filter_sharpness),
        pass: Number(values.pass),
        sns_strength: Number(values.sns_strength),
        segments: Number(values.segments),
        partitions: Number(values.partitions),
        autofilter: values.autofilter ? 1 : 0
      };
    }
    if (codec === "wp2") {
      return {
        quality: values.lossless ? 100 : Number(values.quality),
        alpha_quality: values.separate_alpha_quality ? Number(values.alpha_quality) : 75,
        effort: Number(values.effort),
        pass: Number(values.pass),
        sns: Number(values.sns),
        uv_mode: Number(values.uv_mode),
        csp_type: Number(values.csp_type),
        error_diffusion: Number(values.error_diffusion),
        use_random_matrix: Boolean(values.use_random_matrix)
      };
    }
    return {};
  }

  async function createOutputPreview(encoded, processed) {
    const mimeType = encoded.mimeType;
    if (mimeType === "image/jxl" || mimeType === "image/qoi" || mimeType === "image/wp2") {
      const bundle = mimeType === "image/jxl" ? "jxl" : mimeType === "image/qoi" ? "qoi" : "wp2";
      const module = await ensureCodecBundle(bundle, encoded.codecLabel || bundle, state.encodeToken);
      const imageData = await module.decode(new Uint8Array(await encoded.blob.arrayBuffer()));
      return { kind: "imagedata", imageData, warning: "" };
    }
    try {
      const bitmap = await createImageBitmap(encoded.blob);
      return { kind: "bitmap", bitmap, warning: "" };
    } catch (error) {
      return {
        kind: "imagedata",
        imageData: processed,
        warning: `当前浏览器不能预览 ${encoded.codecLabel || "这个格式"} 的输出，但文件可以正常下载。`
      };
    }
  }

  function drawOutputPreview(preview) {
    if (preview.kind === "bitmap") {
      drawBitmapToCanvas(els.afterCanvas, preview.bitmap);
      preview.bitmap.close();
    } else {
      drawImageDataToCanvas(els.afterCanvas, preview.imageData);
    }
  }

  function updateOutputUI(encoded, processed, preview) {
    const originalSize = state.file.size;
    const outputSize = encoded.blob.size;
    const difference = originalSize - outputSize;
    const absolutePercent = originalSize ? (Math.abs(difference) / originalSize) * 100 : 0;
    const percentText = formatPercent(absolutePercent);
    const negligible = absolutePercent < 0.05;
    const smaller = difference > 0 && !negligible;
    const larger = difference < 0 && !negligible;
    const codec = CODECS[state.codec];

    els.outputCodecLabel.textContent = encoded.codecLabel || codec.label;
    els.outputCodecLabel.title = encoded.codecLabel || codec.label;
    els.outputName.textContent = encoded.fileName;
    els.outputName.title = encoded.fileName;
    els.statOutput.textContent = formatBytes(outputSize);
    const shownShort = MIME_SHORT[encoded.mimeType] || codec.short;
    els.statOutputFormat.textContent = `${shownShort} · ${encoded.width} × ${encoded.height}`;
    els.summaryOriginal.textContent = formatBytes(originalSize);
    els.summaryOutput.textContent = formatBytes(outputSize);
    els.summaryMethod.textContent = `${codec.label} · ${encoded.width} × ${encoded.height}`;
    els.outputDock.classList.toggle("is-larger", larger);
    els.outputDock.classList.remove("is-busy");

    let percentTextWithSign = "0%";
    let direction = "持平";
    if (smaller) {
      percentTextWithSign = `−${percentText}%`;
      direction = "更小";
    } else if (larger) {
      percentTextWithSign = `+${percentText}%`;
      direction = "变大";
    }
    els.savingNumber.textContent = percentTextWithSign;
    els.savingUnit.textContent = direction;
    els.summaryDelta.textContent = smaller
      ? `−${percentText}% · 省下 ${formatBytes(difference)}`
      : larger
        ? `+${percentText}% · 多了 ${formatBytes(-difference)}`
        : "基本持平";
    els.savingDetail.textContent = `${formatBytes(originalSize)} → ${formatBytes(outputSize)}，${direction}，输出文件 ${encoded.fileName}`;

    const warnings = [];
    if (preview.warning) {
      warnings.push(preview.warning);
    }
    if (larger) {
      let suggestion = "可以降低质量或换用体积更小的编码格式。";
      if (state.codec === "browserPNG" || state.codec === "oxiPNG" || state.codec === "qoi") {
        suggestion = "PNG / QOI 属于无损或低压缩格式，想明显减小体积请改用 AVIF、WebP 或 MozJPEG。";
      } else if (state.codec === "identity") {
        suggestion = "原始图片不会重新压缩，可以切换到 AVIF 或 WebP。";
      } else if (state.codec === "mozJPEG" || state.codec === "browserJPEG") {
        suggestion = "可以继续降低质量，或者换用 AVIF / WebP。";
      } else if (state.codec === "jxl") {
        suggestion = "JPEG XL 默认参数可能比原格式更大，可以降低质量或提高编码努力。";
      }
      warnings.push(`输出比原图大 ${formatPercent((outputSize - originalSize) / originalSize * 100)}%。${suggestion}`);
    }
    if (state.resizeFallback) {
      warnings.push("尺寸调整模块加载失败，已改用浏览器高画质缩放。");
    }
    if (encoded.passthrough) {
      warnings.push("当前选择「Original Image」，未重新编码，输出就是原文件。");
    }
    if (warnings.length) {
      els.warning.textContent = warnings.join(" ");
      els.warning.hidden = false;
      els.warning.classList.toggle("is-info", !larger && Boolean(encoded.passthrough || preview.warning));
    } else {
      els.warning.hidden = true;
      els.warning.textContent = "";
    }
    els.downloadButton.disabled = false;
    refreshActionState();
  }

  function markEncodeFailure(message) {
    state.outputBlob = null;
    state.outputName = "";
    state.outputMimeType = "";
    state.outputWidth = 0;
    state.outputHeight = 0;
    els.statOutput.textContent = "—";
    els.statOutputFormat.textContent = "生成失败";
    els.savingNumber.textContent = "—";
    els.savingUnit.textContent = "";
    els.summaryOutput.textContent = "—";
    els.summaryDelta.textContent = "—";
    els.summaryMethod.textContent = "—";
    els.outputName.textContent = "生成失败";
    els.outputName.title = message;
    els.warning.textContent = message;
    els.warning.hidden = false;
    els.warning.classList.remove("is-info");
    els.outputDock.classList.remove("is-larger");
    setLive("error", "生成失败");
    refreshActionState();
    showToast(message, "error");
  }

  async function ensureCodecBundle(name, label, token) {
    if (!name) {
      return null;
    }
    if (window.SquooshCodecs && window.SquooshCodecs[name]) {
      return window.SquooshCodecs[name];
    }
    if (!codecLoads[name]) {
      setLive("busy", `正在加载 ${label || name} 编码器…`);
      codecLoads[name] = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = new URL(`codecs/${name}.js`, document.baseURI).href;
        script.async = true;
        script.onload = () => {
          const loaded = window.SquooshCodecs && window.SquooshCodecs[name];
          if (loaded) {
            resolve(loaded);
          } else {
            delete codecLoads[name];
            reject(new Error(`编码器文件 ${name}.js 已加载，但没有注册编码模块。`));
          }
        };
        script.onerror = () => {
          delete codecLoads[name];
          reject(new Error(`无法加载 ${label || name} 编码器（codecs/${name}.js）。请确认文件完整。`));
        };
        document.head.append(script);
      });
    }
    const module = await codecLoads[name];
    if (token !== undefined && token !== state.encodeToken) {
      throw new Error("编码已取消。");
    }
    return module;
  }

  function buildBaseName() {
    const originalName = state.file && state.file.name ? state.file.name : "image";
    const withoutExtension = originalName.replace(/\.[^.]+$/, "");
    return (withoutExtension || "image").replace(/[\\/:*?"<>|]/g, "_").trim().slice(0, 90) || "image";
  }

  function buildOutputName(baseName, extension) {
    return `${baseName}.${extension}`;
  }

  function clearCanvas(canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }

  function downloadOutput() {
    if (!state.outputBlob || !state.outputName) {
      return;
    }
    const url = URL.createObjectURL(state.outputBlob);
    const link = document.createElement("a");
    link.href = url;
    link.download = state.outputName;
    link.rel = "noopener";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast(`已开始下载：${state.outputName}`);
  }

  function resetSettings() {
    state.codec = DEFAULT_CODEC;
    buildCodecDefaults();
    state.resize = {
      enabled: false,
      method: "lanczos3",
      preset: "1",
      width: state.sourceWidth,
      height: state.sourceHeight,
      maintainAspect: true,
      premultiply: true,
      linearRGB: true
    };
    state.palette = { enabled: false, colors: 256, dither: 1 };
    state.view.rotation = 0;
    state.view.split = 50;
    state.view.smoothing = true;
    state.view.background = true;
    state.view.fitMode = true;
    state.view.panX = 0;
    state.view.panY = 0;
    syncCodecUI();
    syncResizeUI();
    syncPaletteUI();
    updateSmoothingUI();
    updateBackgroundUI();
    setSplit(50);
    renderBeforePreview();
    if (state.sourceImage) {
      fitView(true);
      scheduleEncode(0);
    }
    showToast("已恢复默认设置。");
  }

  function setSettingsOpen(open) {
    const shouldOpen = Boolean(open);
    els.editorView.classList.toggle("is-settings-open", shouldOpen);
    els.settingsToggle.setAttribute("aria-expanded", String(shouldOpen));
    els.settingsBackdrop.hidden = !shouldOpen;
    const sheetIsOpen = shouldOpen && window.matchMedia("(max-width: 980px)").matches;
    for (const part of [els.editorView.querySelector(".editor-topbar"), els.editorView.querySelector(".editor-hud"), els.stage]) {
      if (part) {
        part.inert = sheetIsOpen;
      }
    }
  }

  async function loadSample() {
    if (typeof window.createSampleImageBlob !== "function") {
      showToast("示例图片生成器没有加载。", "error");
      return;
    }
    els.sampleButton.disabled = true;
    els.sampleButton.setAttribute("aria-busy", "true");
    try {
      const blob = await window.createSampleImageBlob();
      const file = new File([blob], "山湖日落-示例.jpg", {
        type: "image/jpeg",
        lastModified: Date.now()
      });
      await handleFile(file);
    } catch (error) {
      console.error(error);
      showToast("示例图片生成失败，请直接选择一张图片。", "error");
    } finally {
      els.sampleButton.disabled = false;
      els.sampleButton.removeAttribute("aria-busy");
    }
  }

  function hasFilePayload(event) {
    const transfer = event.dataTransfer;
    if (!transfer) {
      return false;
    }
    if (transfer.files && transfer.files.length > 0) {
      return true;
    }
    return Array.from(transfer.types || []).includes("Files");
  }

  function setDragOverlay(visible) {
    els.dropOverlay.hidden = !visible;
  }

  function onDragEnter(event) {
    if (!hasFilePayload(event)) {
      return;
    }
    event.preventDefault();
    state.dragDepth += 1;
    setDragOverlay(true);
  }

  function onDragOver(event) {
    if (!hasFilePayload(event)) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "copy";
    }
  }

  function onDragLeave(event) {
    if (state.dragDepth === 0) {
      return;
    }
    state.dragDepth = Math.max(0, state.dragDepth - 1);
    if (state.dragDepth === 0) {
      setDragOverlay(false);
    }
  }

  function onDrop(event) {
    if (!hasFilePayload(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    state.dragDepth = 0;
    setDragOverlay(false);
    const files = Array.from(event.dataTransfer.files || []);
    if (!files.length) {
      return;
    }
    if (files.length > 1) {
      showToast("一次只能处理一张图片，已载入第一张。");
    }
    handleFile(files[0]);
  }

  function showToast(message, kind) {
    window.clearTimeout(state.toastTimer);
    els.toast.textContent = message;
    els.toast.dataset.kind = kind || "info";
    els.toast.classList.add("is-visible");
    state.toastTimer = window.setTimeout(() => {
      els.toast.classList.remove("is-visible");
    }, 4400);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function clampNumber(value, min, max) {
    if (!Number.isFinite(value)) {
      return NaN;
    }
    return clamp(value, min, max);
  }

  function setRangeFill(range, value, min, max) {
    if (!range || !Number.isFinite(Number(value))) {
      return;
    }
    const span = Number(max) - Number(min);
    if (!span) {
      return;
    }
    const percent = clamp(((Number(value) - Number(min)) / span) * 100, 0, 100);
    range.style.setProperty("--range-percent", `${percent.toFixed(2)}%`);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
