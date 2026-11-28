(function () {
  'use strict';

  // 单页画布长边上限，避免超高 DPI + 超大版面把内存撑爆
  var MAX_CANVAS_SIDE = 5000;

  var FORMATS = {
    'image/png': {
      label: 'PNG',
      ext: 'png',
      quality: false,
      note: 'PNG 无损且支持透明背景，文字、线条最清晰，但体积最大。'
    },
    'image/jpeg': {
      label: 'JPEG',
      ext: 'jpg',
      quality: true,
      note: 'JPEG 有损压缩，体积最小、兼容性最好，适合照片和扫描件，不支持透明。'
    },
    'image/webp': {
      label: 'WebP',
      ext: 'webp',
      quality: true,
      note: 'WebP 在同等画质下比 JPEG 更小，现代浏览器都支持；个别老系统可能打不开。'
    }
  };

  var PDF_WORKER_SRC = new URL('../压缩/pdf.worker.min.js', location.href).href;

  var state = {
    items: [],       // 已选择的 PDF：{id, file, doc, pageCount, firstPage, status, error}
    nextId: 1,
    format: 'image/png',
    results: [],     // 输出图片：{fileId, fileName, page, digits, ext, blob, url, width, height}
    busy: false,
    cancelled: false,
    webpOk: true,
    lbIndex: -1      // 大图预览当前下标
  };

  var $ = function (id) {
    return document.getElementById(id);
  };

  var els = {
    fileInput: $('fileInput'),
    dropzone: $('dropzone'),
    dzTitle: $('dzTitle'),
    fileList: $('fileList'),
    fileCount: $('fileCount'),
    fileItems: $('fileItems'),
    clearFilesBtn: $('clearFilesBtn'),
    formatGroup: $('formatGroup'),
    formatNote: $('formatNote'),
    rangeField: $('rangeField'),
    rangeInput: $('rangeInput'),
    rangeHint: $('rangeHint'),
    dpiSelect: $('dpiSelect'),
    sizeHint: $('sizeHint'),
    qualityRange: $('qualityRange'),
    qualityValue: $('qualityValue'),
    qualityHint: $('qualityHint'),
    alphaToggle: $('alphaToggle'),
    convertBtn: $('convertBtn'),
    cancelBtn: $('cancelBtn'),
    zipBtn: $('zipBtn'),
    resetBtn: $('resetBtn'),
    progressBox: $('progressBox'),
    progressLabel: $('progressLabel'),
    progressPercent: $('progressPercent'),
    progressDetail: $('progressDetail'),
    progressEta: $('progressEta'),
    barFill: $('barFill'),
    resultBox: $('resultBox'),
    statCount: $('statCount'),
    statSize: $('statSize'),
    statPixels: $('statPixels'),
    statTime: $('statTime'),
    resultNote: $('resultNote'),
    errorBox: $('errorBox'),
    previewHint: $('previewHint'),
    thumbGrid: $('thumbGrid'),
    lightbox: $('lightbox'),
    lbImg: $('lbImg'),
    lbCaption: $('lbCaption'),
    lbOpen: $('lbOpen'),
    lbSave: $('lbSave'),
    lbClose: $('lbClose'),
    lbPrev: $('lbPrev'),
    lbNext: $('lbNext')
  };

  /* ---------------- 工具函数 ---------------- */

  function formatFileSize(bytes) {
    if (!bytes) return '0 B';
    var units = ['B', 'KB', 'MB', 'GB'];
    var i = Math.floor(Math.log(bytes) / Math.log(1024));
    i = Math.min(i, units.length - 1);
    return (bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2) + ' ' + units[i];
  }

  function formatDuration(ms) {
    var sec = Math.round(ms / 1000);
    if (sec < 60) return sec + ' 秒';
    var min = Math.floor(sec / 60);
    return min + ' 分 ' + (sec % 60) + ' 秒';
  }

  function pad(num, digits) {
    var text = String(num);
    while (text.length < digits) text = '0' + text;
    return text;
  }

  // 文件名里不能出现路径分隔符和 Windows 保留字符
  function safeName(name) {
    return String(name || 'document').replace(/[\\/:*?"<>|]/g, '_');
  }

  function baseOf(fileName) {
    return String(fileName || 'document').replace(/\.pdf$/i, '');
  }

  function resultFileName(item) {
    return safeName(baseOf(item.fileName)) + '-' + pad(item.page, item.digits) + '.' + item.ext;
  }

  // 先把进度条画出来再继续干活；后台标签页 rAF 会暂停，用定时器兜底
  function yieldToUI() {
    return new Promise(function (resolve) {
      var settled = false;
      var finish = function () {
        if (settled) return;
        settled = true;
        resolve();
      };
      requestAnimationFrame(function () {
        setTimeout(finish, 0);
      });
      setTimeout(finish, 150);
    });
  }

  function showNotice(message, type) {
    els.errorBox.className = 'notice ' + (type || 'error');
    els.errorBox.textContent = message;
    els.errorBox.hidden = false;
  }

  function clearNotice() {
    els.errorBox.hidden = true;
    els.errorBox.textContent = '';
  }

  function setProgress(percent, label, detail, eta) {
    var pct = Math.max(0, Math.min(100, percent));
    els.progressBox.hidden = false;
    els.barFill.classList.remove('indeterminate');
    els.barFill.style.width = pct.toFixed(1) + '%';
    els.progressPercent.textContent = Math.round(pct) + '%';
    if (label !== undefined) els.progressLabel.textContent = label;
    els.progressDetail.textContent = detail || '\u00a0';
    els.progressEta.textContent = eta || '\u00a0';
  }

  function hideProgress() {
    els.progressBox.hidden = true;
    els.barFill.classList.remove('indeterminate');
    els.barFill.style.width = '0%';
    els.progressDetail.textContent = '\u00a0';
    els.progressEta.textContent = '\u00a0';
  }

  function supportsWebp() {
    var canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    return canvas.toDataURL('image/webp').indexOf('data:image/webp') === 0;
  }

  /* ---------------- pdf.js 假 Worker（file:// 下不能创建 Worker） ---------------- */

  function ensurePdfWorker() {
    if (location.protocol !== 'file:' || window.pdfjsWorker) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = PDF_WORKER_SRC;
      script.onload = function () { resolve(); };
      script.onerror = function () { reject(new Error('PDF 渲染引擎加载失败')); };
      document.head.appendChild(script);
    });
  }

  /* ---------------- 页码解析 ---------------- */

  function allPages(total) {
    var list = [];
    for (var i = 1; i <= total; i++) list.push(i);
    return list;
  }

  // 支持 1 / 1,3,5 / 2-5 / 1,3-5,7，返回去重升序的页码数组
  function parseRange(text, total) {
    var raw = String(text || '').trim();
    if (!raw) return {pages: allPages(total), invalid: false};

    var tokens = raw.split(/[,，、\s]+/).filter(Boolean);
    var set = {};
    var invalid = false;

    tokens.forEach(function (token) {
      var range = /^(\d+)\s*[-~—]\s*(\d+)$/.exec(token);
      if (range) {
        var a = parseInt(range[1], 10);
        var b = parseInt(range[2], 10);
        if (a > b) {
          var tmp = a;
          a = b;
          b = tmp;
        }
        var start = Math.max(1, a);
        var end = Math.min(total, b);
        if (start > end) invalid = true;
        for (var i = start; i <= end; i++) set[i] = true;
        return;
      }
      if (/^\d+$/.test(token)) {
        var page = parseInt(token, 10);
        if (page >= 1 && page <= total) set[page] = true;
        else invalid = true;
        return;
      }
      invalid = true;
    });

    var pages = Object.keys(set).map(Number).sort(function (x, y) { return x - y; });
    return {pages: pages, invalid: invalid};
  }

  function readyItems() {
    return state.items.filter(function (item) {
      return item.status === 'ready';
    });
  }

  // 页面范围对所有文件生效，这里汇总出总张数并给出提示
  function refreshRangeHint() {
    var ready = readyItems();
    els.rangeField.classList.remove('is-invalid');
    els.rangeHint.classList.remove('is-warn');

    if (!state.items.length) {
      els.rangeHint.textContent = '支持单页 1、多页 1,3,5、范围 2-5 及组合，所有文件分别按此取页';
      return;
    }
    if (!ready.length) {
      els.rangeHint.textContent = '文件解析中，稍后可按页筛选';
      return;
    }

    var totalPages = ready.reduce(function (sum, item) {
      return sum + item.pageCount;
    }, 0);

    if (!els.rangeInput.value.trim()) {
      els.rangeHint.textContent = '共 ' + ready.length + ' 个文件 / ' + totalPages + ' 页，留空即全部导出';
      return;
    }

    var count = 0;
    var invalid = false;
    var sample = [];
    ready.forEach(function (item) {
      var parsed = parseRange(els.rangeInput.value, item.pageCount);
      count += parsed.pages.length;
      invalid = invalid || parsed.invalid;
      if (!sample.length && parsed.pages.length) sample = parsed.pages;
    });

    if (!count) {
      els.rangeField.classList.add('is-invalid');
      els.rangeHint.classList.add('is-warn');
      els.rangeHint.textContent = '没有可输出的页码（最大的文件共 ' + ready.reduce(function (m, i) {
        return Math.max(m, i.pageCount);
      }, 0) + ' 页）';
      return;
    }

    var preview = sample.length > 6 ? sample.slice(0, 6).join(',') + ' …' : sample.join(',');
    els.rangeHint.textContent = '将输出 ' + count + ' 张，各文件分别取第 ' + preview + ' 页'
      + (invalid ? '（超出页数的部分已忽略）' : '');

    if (invalid) {
      els.rangeField.classList.add('is-invalid');
      els.rangeHint.classList.add('is-warn');
    }
  }

  /* ---------------- 像素预估 ---------------- */

  function targetSize(base, dpi) {
    var longSide = Math.max(base.width, base.height) || 1;
    var scale = dpi / 72;
    if (longSide * scale > MAX_CANVAS_SIDE) scale = MAX_CANVAS_SIDE / longSide;
    scale = Math.max(scale, 0.1);
    return {
      scale: scale,
      width: Math.max(1, Math.round(base.width * scale)),
      height: Math.max(1, Math.round(base.height * scale))
    };
  }

  function refreshSizeHint() {
    var first = null;
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].firstPage) {
        first = state.items[i];
        break;
      }
    }
    if (!first) {
      els.sizeHint.textContent = '选择 PDF 后可预估单页像素尺寸';
      return;
    }
    var dpi = parseInt(els.dpiSelect.value, 10) || 150;
    var size = targetSize(first.firstPage, dpi);
    els.sizeHint.textContent = '按「' + baseOf(first.file.name) + '」第 1 页计算，单页约 '
      + size.width + ' × ' + size.height + ' 像素';
  }

  /* ---------------- 设置与按钮状态 ---------------- */

  function applyFormat(format) {
    var info = FORMATS[format];
    if (!info) return;
    state.format = format;

    els.formatNote.textContent = info.note;
    Array.prototype.forEach.call(els.formatGroup.querySelectorAll('.mode'), function (btn) {
      var active = btn.dataset.format === format;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    // PNG 无损，质量滑杆无效；JPEG / WebP 才需要
    els.qualityHint.textContent = info.quality
      ? '数值越高画质越好、体积越大，推荐 85~92。'
      : 'PNG 为无损格式，无需设置质量。';
    els.alphaToggle.disabled = format === 'image/jpeg';
  }

  // 转换过程中锁住所有设置；没有可用文件时只让「开始转换」不可点
  function syncUi() {
    var busy = state.busy;
    var hasReady = readyItems().length > 0;

    els.convertBtn.disabled = busy || !hasReady;
    els.dpiSelect.disabled = busy;
    els.rangeInput.disabled = busy;
    els.alphaToggle.disabled = busy || state.format === 'image/jpeg';
    els.qualityRange.disabled = busy || !FORMATS[state.format].quality;
    els.clearFilesBtn.disabled = busy || !state.items.length;

    Array.prototype.forEach.call(els.formatGroup.querySelectorAll('.mode'), function (btn) {
      btn.disabled = busy || (btn.dataset.format === 'image/webp' && !state.webpOk);
    });
  }

  /* ---------------- 文件列表 ---------------- */

  function renderFileList() {
    els.fileList.hidden = !state.items.length;
    els.fileCount.textContent = state.items.length;
    els.fileItems.textContent = '';

    els.dzTitle.textContent = state.items.length
      ? '已选择 ' + state.items.length + ' 个 PDF，可继续点击或拖入添加'
      : '点击选择或拖拽 PDF 文件到这里';

    state.items.forEach(function (item) {
      var li = document.createElement('li');
      li.className = 'file-item';

      var info = document.createElement('div');
      info.className = 'file-info';

      var name = document.createElement('span');
      name.className = 'file-name';
      name.textContent = item.file.name;
      name.title = item.file.name;

      var meta = document.createElement('span');
      meta.className = 'file-meta-line';
      if (item.status === 'loading') {
        meta.textContent = formatFileSize(item.file.size) + ' · 解析中…';
      } else if (item.status === 'error') {
        meta.classList.add('is-error');
        meta.textContent = item.error || '解析失败';
      } else {
        meta.textContent = item.pageCount + ' 页 · ' + formatFileSize(item.file.size);
      }

      info.appendChild(name);
      info.appendChild(meta);

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'file-remove';
      remove.textContent = '×';
      remove.title = '移除';
      remove.setAttribute('aria-label', '移除 ' + item.file.name);
      remove.disabled = state.busy;
      remove.addEventListener('click', function () {
        removeItem(item.id);
      });

      li.appendChild(info);
      li.appendChild(remove);
      els.fileItems.appendChild(li);
    });
  }

  function destroyItem(item) {
    if (item.doc) {
      try { item.doc.destroy(); } catch (e) { /* ignore */ }
      item.doc = null;
    }
  }

  async function parseItem(item) {
    try {
      var pdfjsLib = window.pdfjsLib;
      if (!pdfjsLib) throw new Error('PDF 渲染引擎未加载');

      await ensurePdfWorker();
      pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;

      var buffer = await item.file.arrayBuffer();
      var doc = await pdfjsLib.getDocument({data: new Uint8Array(buffer), verbosity: 0}).promise;

      // 解析途中文件被移除，直接丢掉结果
      if (state.items.indexOf(item) === -1) {
        try { doc.destroy(); } catch (e) { /* ignore */ }
        return;
      }

      item.doc = doc;
      item.pageCount = doc.numPages;

      var firstPage = await doc.getPage(1);
      item.firstPage = firstPage.getViewport({scale: 1});
      firstPage.cleanup();
      item.status = 'ready';
    } catch (error) {
      console.error(error);
      item.status = 'error';
      item.error = '解析失败：' + (error && error.message ? error.message : error);
    }

    renderFileList();
    syncUi();
    refreshRangeHint();
    refreshSizeHint();
  }

  async function addFiles(fileList) {
    if (state.busy || !fileList || !fileList.length) return;

    var files = [];
    var rejected = 0;
    Array.prototype.forEach.call(fileList, function (file) {
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') files.push(file);
      else rejected++;
    });

    clearNotice();
    if (rejected) showNotice('已忽略 ' + rejected + ' 个非 PDF 文件。', 'warn');
    if (!files.length) return;

    // 新文件进来，之前的输出作废
    clearResults();

    var added = files.map(function (file) {
      var item = {
        id: state.nextId++,
        file: file,
        doc: null,
        pageCount: 0,
        firstPage: null,
        status: 'loading',
        error: ''
      };
      state.items.push(item);
      return item;
    });

    renderFileList();
    refreshRangeHint();
    syncUi();

    // 逐个解析，避免多个大文件同时解压把内存拉满
    for (var i = 0; i < added.length; i++) {
      if (state.busy || state.items.indexOf(added[i]) === -1) continue;
      await parseItem(added[i]);
    }
  }

  function removeItem(id) {
    if (state.busy) return;
    var index = -1;
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].id === id) {
        index = i;
        break;
      }
    }
    if (index < 0) return;

    destroyItem(state.items[index]);
    state.items.splice(index, 1);

    clearResults();
    renderFileList();
    refreshRangeHint();
    refreshSizeHint();
    syncUi();
  }

  function clearFiles() {
    if (state.busy) return;
    state.items.forEach(destroyItem);
    state.items = [];
    clearResults();
    hideProgress();
    clearNotice();
    els.convertBtn.textContent = '开始转换';
    els.previewHint.textContent = '转换完成后可在这里逐张查看与下载';
    renderFileList();
    refreshRangeHint();
    refreshSizeHint();
    syncUi();
  }

  /* ---------------- 转换 ---------------- */

  async function convert() {
    if (state.busy) return;

    var ready = readyItems();
    if (!ready.length) {
      showNotice('请先选择 PDF 文件。');
      return;
    }

    var rawRange = els.rangeInput.value;
    var tasks = [];
    var total = 0;
    var rangeInvalid = false;

    ready.forEach(function (item) {
      var parsed = parseRange(rawRange, item.pageCount);
      if (parsed.invalid) rangeInvalid = true;
      if (parsed.pages.length) {
        tasks.push({item: item, pages: parsed.pages});
        total += parsed.pages.length;
      }
    });

    if (!tasks.length) {
      showNotice('页面范围里没有有效页码，请检查后重试。');
      els.rangeField.classList.add('is-invalid');
      els.rangeHint.classList.add('is-warn');
      return;
    }

    clearNotice();
    clearResults();
    if (rangeInvalid) showNotice('部分页码超出文件页数，已自动忽略。', 'warn');

    var format = state.format;
    var info = FORMATS[format];
    var dpi = parseInt(els.dpiSelect.value, 10) || 150;
    var quality = (parseInt(els.qualityRange.value, 10) || 92) / 100;
    // JPEG 不支持透明，统一铺白底
    var alpha = els.alphaToggle.checked && format !== 'image/jpeg';
    var startedAt = performance.now();

    state.busy = true;
    state.cancelled = false;
    els.convertBtn.textContent = '转换中…';
    els.cancelBtn.hidden = false;
    els.cancelBtn.disabled = false;
    els.zipBtn.disabled = true;
    renderFileList();
    syncUi();

    var canvas = document.createElement('canvas');
    var results = [];
    var failed = 0;
    var done = 0;

    setProgress(2, '开始渲染…', '共 ' + total + ' 张 · ' + info.label + ' ' + dpi + ' DPI', '');

    for (var t = 0; t < tasks.length && !state.cancelled; t++) {
      var task = tasks[t];
      var digits = String(task.item.pageCount).length;

      for (var p = 0; p < task.pages.length; p++) {
        if (state.cancelled) break;

        var pageNo = task.pages[p];
        var page = null;
        try {
          page = await task.item.doc.getPage(pageNo);
          var viewport = page.getViewport({scale: targetSize(page.getViewport({scale: 1}), dpi).scale});
          var w = Math.max(1, Math.round(viewport.width));
          var h = Math.max(1, Math.round(viewport.height));

          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d', {alpha: alpha});
          if (alpha) {
            // 画布改尺寸后本来就是透明的，这里只清掉可能的残留
            ctx.clearRect(0, 0, w, h);
          } else {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
          }

          await page.render({canvasContext: ctx, viewport: viewport}).promise;
          page.cleanup();

          var blob = await new Promise(function (resolve) {
            canvas.toBlob(resolve, format, quality);
          });
          if (!blob) throw new Error('图片编码失败');

          results.push({
            fileId: task.item.id,
            fileName: task.item.file.name,
            page: pageNo,
            digits: digits,
            ext: info.ext,
            blob: blob,
            url: URL.createObjectURL(blob),
            width: w,
            height: h
          });
        } catch (error) {
          failed++;
          if (page) {
            try { page.cleanup(); } catch (e) { /* ignore */ }
          }
          console.error('第 ' + pageNo + ' 页转换失败:', error);
        }

        done++;
        var elapsed = performance.now() - startedAt;
        var eta = '';
        if (done >= 2 && done < total) {
          eta = '预计剩余 ' + formatDuration((elapsed / done) * (total - done));
        }
        setProgress(
          4 + (done / total) * 94,
          '正在渲染第 ' + done + ' / ' + total + ' 张',
          '已完成 ' + results.length + ' 张 · 已用时 ' + formatDuration(elapsed),
          eta
        );

        await yieldToUI();
      }
    }

    var wasCancelled = state.cancelled;
    state.results = results;
    state.busy = false;
    state.cancelled = false;
    els.cancelBtn.hidden = true;

    els.convertBtn.textContent = results.length ? '重新转换' : '开始转换';
    els.zipBtn.disabled = results.length < 1;
    renderFileList();
    syncUi();

    if (!results.length) {
      hideProgress();
      if (wasCancelled) showNotice('已取消，没有生成任何图片。', 'warn');
      else showNotice(failed ? '所有页面都转换失败了，请换一个 PDF 试试。' : '没有生成任何图片。');
      return;
    }

    setProgress(100, wasCancelled ? '已取消' : '转换完成', '共 ' + results.length + ' 张', '');
    showResults(results, total, failed, format, dpi, alpha, performance.now() - startedAt, wasCancelled);
  }

  function showResults(results, requested, failed, format, dpi, alpha, elapsed, wasCancelled) {
    var info = FORMATS[format];
    var bytes = results.reduce(function (sum, item) { return sum + item.blob.size; }, 0);
    var first = results[0];
    var fileCount = {};

    results.forEach(function (item) {
      fileCount[item.fileId] = true;
    });

    els.statCount.textContent = results.length + ' 张';
    els.statSize.textContent = formatFileSize(bytes);
    els.statPixels.textContent = first.width + ' × ' + first.height;
    els.statTime.textContent = formatDuration(elapsed);
    els.resultBox.hidden = false;

    var note = info.label + ' · ' + dpi + ' DPI · ' + (alpha ? '透明背景' : '白色背景')
      + ' · 来自 ' + Object.keys(fileCount).length + ' 个 PDF';
    if (wasCancelled) note = '已取消，只保留了已完成的图片 · ' + note;
    if (failed) note += ' · ' + failed + ' 页渲染失败已跳过';
    els.resultNote.textContent = note + '。图片只保存在本机，刷新页面即清空。';
    els.resultNote.hidden = false;

    els.previewHint.textContent = '共 ' + results.length + ' 张，点击缩略图可放大预览';
    renderThumbs();
  }

  /* ---------------- 输出预览 ---------------- */

  function renderEmptyThumbs() {
    els.thumbGrid.textContent = '';
    var empty = document.createElement('div');
    empty.className = 'thumbs-empty';
    empty.textContent = '还没有生成图片';
    els.thumbGrid.appendChild(empty);
  }

  function buildThumb(index) {
    var item = state.results[index];

    var card = document.createElement('div');
    card.className = 'thumb-card';

    var frame = document.createElement('button');
    frame.type = 'button';
    frame.className = 'thumb-frame';
    frame.title = '点击放大预览';

    var img = document.createElement('img');
    img.src = item.url;
    img.alt = baseOf(item.fileName) + ' 第 ' + item.page + ' 页';
    // 页数多时只解码看得到的图，避免一次性吃掉大量内存
    img.loading = 'lazy';

    var no = document.createElement('span');
    no.className = 'thumb-no';
    no.textContent = 'P' + item.page;

    frame.appendChild(img);
    frame.appendChild(no);
    frame.addEventListener('click', function () {
      openLightbox(index);
    });

    var meta = document.createElement('div');
    meta.className = 'thumb-meta';
    var size = document.createElement('span');
    size.textContent = formatFileSize(item.blob.size);
    var px = document.createElement('strong');
    px.textContent = item.width + '×' + item.height;
    meta.appendChild(size);
    meta.appendChild(px);

    var save = document.createElement('button');
    save.type = 'button';
    save.className = 'thumb-dl';
    save.textContent = '保存图片';
    save.addEventListener('click', function () {
      downloadBlob(item.blob, resultFileName(item));
    });

    card.appendChild(frame);
    card.appendChild(meta);
    card.appendChild(save);
    return card;
  }

  // 按 PDF 分组展示，多个文件时不容易看混
  function renderThumbs() {
    els.thumbGrid.textContent = '';

    var groups = [];
    var map = {};
    state.results.forEach(function (item, index) {
      if (!map[item.fileId]) {
        map[item.fileId] = {name: item.fileName, items: []};
        groups.push(map[item.fileId]);
      }
      map[item.fileId].items.push(index);
    });

    groups.forEach(function (group) {
      var section = document.createElement('section');
      section.className = 'thumb-group';

      var head = document.createElement('div');
      head.className = 'thumb-group-head';
      var title = document.createElement('strong');
      title.textContent = group.name;
      title.title = group.name;
      var count = document.createElement('span');
      count.textContent = group.items.length + ' 张';
      head.appendChild(title);
      head.appendChild(count);

      var grid = document.createElement('div');
      grid.className = 'thumbs';
      group.items.forEach(function (index) {
        grid.appendChild(buildThumb(index));
      });

      section.appendChild(head);
      section.appendChild(grid);
      els.thumbGrid.appendChild(section);
    });
  }

  function clearResults() {
    closeLightbox();
    state.results.forEach(function (item) {
      URL.revokeObjectURL(item.url);
    });
    state.results = [];

    renderEmptyThumbs();
    els.resultBox.hidden = true;
    els.resultNote.hidden = true;
    els.resultNote.textContent = '';
    els.zipBtn.disabled = true;
  }

  /* ---------------- 大图预览 ---------------- */

  function openLightbox(index) {
    var item = state.results[index];
    if (!item) return;

    state.lbIndex = index;
    els.lbImg.src = item.url;
    els.lbImg.alt = baseOf(item.fileName) + ' 第 ' + item.page + ' 页';
    els.lbOpen.href = item.url;
    els.lbOpen.download = resultFileName(item);
    els.lbCaption.textContent = baseOf(item.fileName) + ' · 第 ' + item.page + ' 页 · '
      + item.width + '×' + item.height + ' · ' + formatFileSize(item.blob.size)
      + '（' + (index + 1) + '/' + state.results.length + '）';

    els.lbPrev.disabled = index <= 0;
    els.lbNext.disabled = index >= state.results.length - 1;

    els.lightbox.hidden = false;
    document.body.classList.add('lb-locked');
    els.lbClose.focus();
  }

  function closeLightbox() {
    if (els.lightbox.hidden) return;
    els.lightbox.hidden = true;
    state.lbIndex = -1;
    els.lbImg.removeAttribute('src');
    document.body.classList.remove('lb-locked');
  }

  function stepLightbox(delta) {
    if (state.lbIndex < 0) return;
    var next = state.lbIndex + delta;
    if (next < 0 || next >= state.results.length) return;
    openLightbox(next);
  }

  /* ---------------- 下载 ---------------- */

  function downloadBlob(blob, fileName) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 3000);
  }

  /* ---------------- ZIP 打包（存储模式，图片本身已压缩） ---------------- */

  var CRC_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  // MS-DOS 时间戳格式：秒数精度只有 2 秒
  function dosStamp(date) {
    return {
      time: ((date.getHours() & 31) << 11) | ((date.getMinutes() & 63) << 5) | ((date.getSeconds() / 2) & 31),
      date: (((date.getFullYear() - 1980) & 127) << 9) | (((date.getMonth() + 1) & 15) << 5) | (date.getDate() & 31)
    };
  }

  // 只写不压缩的 ZIP（method 0）：PNG/JPEG/WebP 已经压过，再压一遍只会更慢
  async function buildZip(entries) {
    var encoder = new TextEncoder();
    var stamp = dosStamp(new Date());
    var parts = [];
    var central = [];
    var offset = 0;
    var centralSize = 0;

    for (var i = 0; i < entries.length; i++) {
      var nameBytes = encoder.encode(entries[i].name);
      var data = new Uint8Array(await entries[i].blob.arrayBuffer());
      var crc = crc32(data);

      var local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);       // 解压所需版本
      local.setUint16(6, 0x0800, true);   // bit 11：文件名 UTF-8，中文名解压不乱码
      local.setUint16(8, 0, true);        // 存储，不压缩
      local.setUint16(10, stamp.time, true);
      local.setUint16(12, stamp.date, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, nameBytes.length, true);
      local.setUint16(28, 0, true);

      parts.push(new Uint8Array(local.buffer), nameBytes, data);

      var head = new DataView(new ArrayBuffer(46));
      head.setUint32(0, 0x02014b50, true);
      head.setUint16(4, 20, true);
      head.setUint16(6, 20, true);
      head.setUint16(8, 0x0800, true);
      head.setUint16(10, 0, true);
      head.setUint16(12, stamp.time, true);
      head.setUint16(14, stamp.date, true);
      head.setUint32(16, crc, true);
      head.setUint32(20, data.length, true);
      head.setUint32(24, data.length, true);
      head.setUint16(28, nameBytes.length, true);
      head.setUint32(42, offset, true);

      central.push(new Uint8Array(head.buffer), nameBytes);
      centralSize += head.byteLength + nameBytes.length;

      offset += 30 + nameBytes.length + data.length;
    }

    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);

    return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), {type: 'application/zip'});
  }

  async function downloadZip() {
    if (!state.results.length) return;

    var originalText = els.zipBtn.textContent;
    els.zipBtn.disabled = true;
    els.zipBtn.textContent = '正在打包…';
    clearNotice();

    try {
      // 多个 PDF 时在压缩包里按文件分文件夹，重名自动加序号
      var folders = {};
      var used = {};
      var entries = state.results.map(function (item) {
        if (!folders[item.fileId]) {
          var base = safeName(baseOf(item.fileName));
          var name = base;
          var n = 2;
          while (used[name]) name = base + '-' + n++;
          used[name] = true;
          folders[item.fileId] = name;
        }
        return {name: folders[item.fileId] + '/' + resultFileName(item), blob: item.blob};
      });

      var zip = await buildZip(entries);
      var first = state.results[0];
      var single = Object.keys(folders).length === 1;
      downloadBlob(zip, single ? safeName(baseOf(first.fileName)) + '-图片.zip' : 'PDF转图片-' + Object.keys(folders).length + '个文件.zip');
    } catch (error) {
      console.error(error);
      showNotice('打包失败：' + (error && error.message ? error.message : error));
    } finally {
      els.zipBtn.textContent = originalText;
      els.zipBtn.disabled = !state.results.length;
    }
  }

  /* ---------------- 事件绑定 ---------------- */

  els.fileInput.addEventListener('change', function (event) {
    var files = event.target.files;
    if (files && files.length) addFiles(files);
    // 清空 value，重复选择同一个文件也能再次触发
    event.target.value = '';
  });

  ['dragenter', 'dragover'].forEach(function (type) {
    els.dropzone.addEventListener(type, function (event) {
      event.preventDefault();
      els.dropzone.classList.add('dragover');
    });
  });

  ['dragleave', 'drop'].forEach(function (type) {
    els.dropzone.addEventListener(type, function (event) {
      event.preventDefault();
      els.dropzone.classList.remove('dragover');
    });
  });

  els.dropzone.addEventListener('drop', function (event) {
    var files = event.dataTransfer && event.dataTransfer.files;
    if (files && files.length) addFiles(files);
  });

  els.clearFilesBtn.addEventListener('click', clearFiles);

  els.formatGroup.addEventListener('click', function (event) {
    var btn = event.target.closest('.mode');
    if (!btn || btn.disabled || state.busy) return;
    applyFormat(btn.dataset.format);
    syncUi();
  });

  els.rangeInput.addEventListener('input', refreshRangeHint);

  els.dpiSelect.addEventListener('change', function () {
    refreshSizeHint();
    if (state.results.length) els.previewHint.textContent = '设置已改变，点击「重新转换」按新设置输出';
  });

  els.qualityRange.addEventListener('input', function () {
    els.qualityValue.textContent = els.qualityRange.value;
  });

  els.convertBtn.addEventListener('click', convert);
  els.zipBtn.addEventListener('click', downloadZip);

  els.cancelBtn.addEventListener('click', function () {
    state.cancelled = true;
    els.cancelBtn.disabled = true;
    els.progressLabel.textContent = '正在取消…';
  });

  els.resetBtn.addEventListener('click', function () {
    if (state.busy) return;
    clearFiles();
  });

  // 预览：点背景关闭，点图片不关
  els.lightbox.addEventListener('click', function (event) {
    if (event.target === els.lightbox) closeLightbox();
  });
  els.lbClose.addEventListener('click', closeLightbox);
  els.lbPrev.addEventListener('click', function () { stepLightbox(-1); });
  els.lbNext.addEventListener('click', function () { stepLightbox(1); });
  els.lbSave.addEventListener('click', function () {
    var item = state.results[state.lbIndex];
    if (item) downloadBlob(item.blob, resultFileName(item));
  });

  document.addEventListener('keydown', function (event) {
    if (els.lightbox.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeLightbox();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepLightbox(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepLightbox(1);
    }
  });

  window.addEventListener('beforeunload', function () {
    state.results.forEach(function (item) {
      URL.revokeObjectURL(item.url);
    });
  });

  // 后台标签页会被浏览器降速，提醒用户别切走
  document.addEventListener('visibilitychange', function () {
    if (!state.busy) return;
    if (document.hidden) {
      showNotice('已切到其他标签页，浏览器会降低本页的处理速度，切回即可恢复。', 'warn');
    } else {
      clearNotice();
    }
  });

  /* ---------------- 初始化 ---------------- */

  state.webpOk = supportsWebp();
  if (!state.webpOk) {
    var webpBtn = els.formatGroup.querySelector('[data-format="image/webp"]');
    if (webpBtn) {
      webpBtn.title = '当前浏览器不支持导出 WebP';
    }
  }

  applyFormat('image/png');
  renderFileList();
  syncUi();
})();