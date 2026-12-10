/*
 * 数据生成器 · 界面逻辑
 * 依赖：ddl-parser.js / generator.js / formatters.js / samples.js（均为普通脚本，非模块）
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'sql-data-generator-v1';
  var MAX_ROWS = 100000;
  var MAX_DISPLAY = 400000;
  var PREVIEW_ROWS = 50;

  var DdlParser = window.DdlParser;
  var DataGen = window.DataGen;
  var Fmt = window.DataFormatters;
  var SAMPLES = window.DDL_SAMPLES || {};

  var KINDS = [
    { value: 'string', label: '字符串' },
    { value: 'text', label: '长文本' },
    { value: 'int', label: '整数' },
    { value: 'decimal', label: '小数' },
    { value: 'bool', label: '布尔' },
    { value: 'date', label: '日期' },
    { value: 'datetime', label: '时间' },
    { value: 'time', label: '时刻' },
    { value: 'uuid', label: 'UUID' },
    { value: 'blob', label: '二进制' }
  ];

  var DEFAULT_SETTINGS = {
    count: 100,
    format: 'sql',
    dialect: 'mysql',
    tableName: 't_demo',
    batchSize: 100,
    delimiter: ',',
    seed: '',
    transaction: true,
    createTable: false,
    truncate: false,
    quoteIdentifiers: true,
    oracleBatch: true,
    header: true,
    auto: true
  };

  var state = {
    columns: [],
    schema: '',
    tableComment: '',
    ddl: '',
    sourceDialect: '',
    settings: Object.assign({}, DEFAULT_SETTINGS)
  };

  var parsed = null;      // 最近一次 DDL 解析结果
  var fullText = '';      // 完整生成结果（可能远大于显示区域）
  var lastRows = 0;
  var idSeq = 0;
  var genTimer = null;
  var saveTimer = null;
  var toastTimer = null;

  var el = {};

  function $(id) {
    return document.getElementById(id);
  }

  function nextId() {
    idSeq += 1;
    return 'c' + idSeq + '_' + Date.now().toString(36);
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  /* ------------------------------ 提示 ------------------------------ */

  function toast(msg) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.remove('show');
    }, 2200);
  }

  function setHint(node, text, type) {
    if (!node) return;
    node.textContent = text || '';
    node.className = 'hint' + (type ? ' ' + type : '');
  }

  /* ------------------------------ 持久化 ------------------------------ */

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          columns: state.columns,
          schema: state.schema,
          tableComment: state.tableComment,
          ddl: state.ddl,
          sourceDialect: state.sourceDialect,
          settings: state.settings,
          ddlText: el.ddlInput ? el.ddlInput.value : ''
        }));
      } catch (e) {
        /* 忽略配额或隐私模式错误 */
      }
    }, 400);
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      var data = JSON.parse(raw);
      if (!data || !Array.isArray(data.columns)) return false;
      state.columns = data.columns.filter(function (c) { return c && typeof c.name === 'string'; });
      state.schema = data.schema || '';
      state.tableComment = data.tableComment || '';
      state.ddl = data.ddl || '';
      state.sourceDialect = data.sourceDialect || '';
      state.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings || {});
      if (el.ddlInput && typeof data.ddlText === 'string') el.ddlInput.value = data.ddlText;
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ------------------------------ 列模型 ------------------------------ */

  function toColumn(c, dialect) {
    return {
      id: nextId(),
      name: c.name,
      kind: c.kind,
      baseType: c.baseType,
      rawType: c.rawType,
      length: c.length,
      precision: c.precision,
      scale: c.scale,
      unsigned: c.unsigned,
      nullable: c.nullable,
      primaryKey: c.primaryKey,
      unique: c.unique,
      comment: c.comment,
      defaultValue: c.defaultValue,
      autoIncrement: c.autoIncrement,
      sourceDialect: dialect,
      rule: 'auto',
      params: {},
      suggestion: DdlParser.suggestRule(c),
      nullRate: 0,
      enabled: true
    };
  }

  function blankColumn(index) {
    var col = {
      id: nextId(),
      name: 'column_' + (index + 1),
      kind: 'string',
      baseType: 'varchar',
      rawType: '',
      length: 50,
      precision: null,
      scale: null,
      unsigned: false,
      nullable: true,
      primaryKey: false,
      unique: false,
      comment: '',
      defaultValue: null,
      autoIncrement: false,
      sourceDialect: '',
      rule: 'auto',
      params: {},
      suggestion: null,
      nullRate: 0,
      enabled: true
    };
    col.suggestion = DdlParser.suggestRule(col);
    return col;
  }

  /* ------------------------------ 渲染：列表格 ------------------------------ */

  function makeEl(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function buildRuleSelect(col) {
    var sel = document.createElement('select');
    var groups = {};
    DataGen.RULES.forEach(function (rule) {
      var g = rule.group || '其他';
      if (!groups[g]) {
        groups[g] = document.createElement('optgroup');
        groups[g].label = g;
        sel.appendChild(groups[g]);
      }
      var opt = document.createElement('option');
      opt.value = rule.key;
      opt.textContent = rule.label;
      groups[g].appendChild(opt);
    });
    sel.value = DataGen.RULE_MAP[col.rule] ? col.rule : 'auto';
    return sel;
  }

  function defaultParamFor(col, param) {
    if (col.suggestion && col.suggestion.rule === col.rule &&
      col.suggestion.params && col.suggestion.params[param.key] !== undefined) {
      return col.suggestion.params[param.key];
    }
    return param.def === undefined ? '' : param.def;
  }

  function renderParams(cell, col) {
    cell.textContent = '';
    var rule = DataGen.RULE_MAP[col.rule] || DataGen.RULE_MAP.auto;
    var params = rule.params || [];
    if (!params.length) {
      cell.appendChild(makeEl('span', 'none', col.rule === 'auto'
        ? '按列名与类型自动选择（' + ((col.suggestion && DataGen.RULE_MAP[col.suggestion.rule])
          ? DataGen.RULE_MAP[col.suggestion.rule].label : '随机字符串') + '）'
        : '无参数'));
      return;
    }
    var wrap = makeEl('div', 'params');
    params.forEach(function (p) {
      var label = makeEl('label', 'param');
      label.appendChild(makeEl('span', null, p.label));
      var input;
      if (p.type === 'select') {
        input = document.createElement('select');
        (p.options || []).forEach(function (o) {
          var opt = document.createElement('option');
          opt.value = o.value;
          opt.textContent = o.label;
          input.appendChild(opt);
        });
      } else {
        input = document.createElement('input');
        input.type = p.type === 'number' ? 'number' : 'text';
        if (p.type === 'number') input.step = 'any';
        input.spellcheck = false;
      }
      if (p.key === 'values' || p.key === 'pattern' || p.key === 'value' || p.key === 'prefix') {
        input.className = 'wide';
      }
      var current = col.params[p.key];
      if (current === undefined || current === null || current === '') {
        current = defaultParamFor(col, p);
        col.params[p.key] = current;
      }
      input.value = current;
      input.addEventListener('input', function () {
        col.params[p.key] = input.value;
        scheduleGenerate();
        save();
      });
      label.appendChild(input);
      wrap.appendChild(label);
    });
    cell.appendChild(wrap);
  }

  function buildRow(col, index) {
    var tr = document.createElement('tr');

    tr.appendChild(makeEl('td', 'c-idx', String(index + 1)));

    // 列名 + 注释
    var tdName = makeEl('td', 'c-name');
    var nameWrap = makeEl('div', 'col-name-wrap');
    var nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = col.name;
    nameInput.spellcheck = false;
    nameInput.setAttribute('aria-label', '列名');
    nameInput.addEventListener('input', function () {
      col.name = nameInput.value;
      scheduleGenerate();
      save();
    });
    nameWrap.appendChild(nameInput);
    if (col.comment) {
      var cm = makeEl('div', 'col-comment', col.comment);
      cm.title = col.comment;
      nameWrap.appendChild(cm);
    }
    tdName.appendChild(nameWrap);
    tr.appendChild(tdName);

    // 类型 + 原始类型 + 标记
    var tdType = makeEl('td', 'c-type');
    var typeWrap = makeEl('div', 'col-type-wrap');
    var kindSel = document.createElement('select');
    KINDS.forEach(function (k) {
      var opt = document.createElement('option');
      opt.value = k.value;
      opt.textContent = k.label;
      kindSel.appendChild(opt);
    });
    kindSel.value = col.kind || 'string';
    kindSel.setAttribute('aria-label', '列类型');
    kindSel.addEventListener('change', function () {
      col.kind = kindSel.value;
      col.rawType = '';
      col.sourceDialect = '';
      col.suggestion = DdlParser.suggestRule(col);
      rawNode.textContent = '';
      renderParams(tdParams, col);
      scheduleGenerate();
      save();
    });
    typeWrap.appendChild(kindSel);
    var rawNode = makeEl('div', 'raw', col.rawType || '');
    typeWrap.appendChild(rawNode);
    var badges = makeEl('div', 'badges');
    if (col.primaryKey) badges.appendChild(makeEl('span', 'badge', '主键'));
    if (col.unique) badges.appendChild(makeEl('span', 'badge uq', '唯一'));
    if (col.nullable === false) badges.appendChild(makeEl('span', 'badge nn', '非空'));
    if (col.autoIncrement) badges.appendChild(makeEl('span', 'badge', '自增'));
    if (badges.childNodes.length) typeWrap.appendChild(badges);
    tdType.appendChild(typeWrap);
    tr.appendChild(tdType);

    // 规则
    var tdRule = makeEl('td', 'c-rule');
    var ruleSel = buildRuleSelect(col);
    var tdParams = makeEl('td', 'c-params');
    ruleSel.addEventListener('change', function () {
      col.rule = ruleSel.value;
      col.params = {};
      if (col.suggestion && col.suggestion.rule === col.rule) {
        col.params = Object.assign({}, col.suggestion.params);
      }
      renderParams(tdParams, col);
      scheduleGenerate();
      save();
    });
    tdRule.appendChild(ruleSel);
    tr.appendChild(tdRule);

    renderParams(tdParams, col);
    tr.appendChild(tdParams);

    // 空值率
    var tdNull = makeEl('td', 'c-null');
    var nullInput = document.createElement('input');
    nullInput.type = 'number';
    nullInput.min = '0';
    nullInput.max = '100';
    nullInput.step = '1';
    nullInput.value = col.nullRate || 0;
    nullInput.setAttribute('aria-label', '空值率百分比');
    nullInput.addEventListener('input', function () {
      col.nullRate = clamp(Number(nullInput.value) || 0, 0, 100);
      scheduleGenerate();
      save();
    });
    tdNull.appendChild(nullInput);
    tr.appendChild(tdNull);

    // 唯一
    var tdUniq = makeEl('td', 'c-uniq');
    var uniqInput = document.createElement('input');
    uniqInput.type = 'checkbox';
    uniqInput.checked = !!col.unique;
    uniqInput.setAttribute('aria-label', '唯一');
    uniqInput.addEventListener('change', function () {
      col.unique = uniqInput.checked;
      scheduleGenerate();
      save();
    });
    tdUniq.appendChild(uniqInput);
    tr.appendChild(tdUniq);

    // 操作
    var tdOps = makeEl('td', 'c-ops');
    var up = makeEl('button', 'btn icon', '↑');
    up.type = 'button';
    up.title = '上移';
    up.disabled = index === 0;
    up.addEventListener('click', function () {
      if (index === 0) return;
      var tmp = state.columns[index - 1];
      state.columns[index - 1] = state.columns[index];
      state.columns[index] = tmp;
      renderColumns();
      scheduleGenerate();
      save();
    });
    var down = makeEl('button', 'btn icon', '↓');
    down.type = 'button';
    down.title = '下移';
    down.disabled = index === state.columns.length - 1;
    down.addEventListener('click', function () {
      if (index >= state.columns.length - 1) return;
      var tmp = state.columns[index + 1];
      state.columns[index + 1] = state.columns[index];
      state.columns[index] = tmp;
      renderColumns();
      scheduleGenerate();
      save();
    });
    var del = makeEl('button', 'btn icon danger', '✕');
    del.type = 'button';
    del.title = '删除该列';
    del.addEventListener('click', function () {
      state.columns.splice(index, 1);
      renderColumns();
      scheduleGenerate();
      save();
    });
    tdOps.appendChild(up);
    tdOps.appendChild(down);
    tdOps.appendChild(del);
    tr.appendChild(tdOps);

    return tr;
  }

  function renderColumns() {
    var body = el.colBody;
    body.textContent = '';
    state.columns.forEach(function (col, i) {
      body.appendChild(buildRow(col, i));
    });
    el.colEmpty.hidden = state.columns.length > 0;
  }

  /* ------------------------------ DDL 识别 ------------------------------ */

  function parseDdl() {
    var sql = el.ddlInput.value;
    if (!sql.trim()) {
      setHint(el.parseHint, '请先粘贴 CREATE TABLE 语句', 'warn');
      return;
    }
    var result = DdlParser.parse(sql);
    parsed = result;
    if (!result.tables.length) {
      setHint(el.parseHint, '没有识别到 CREATE TABLE 语句，请检查内容是否完整', 'err');
      el.tableSelect.textContent = '';
      return;
    }
    el.tableSelect.textContent = '';
    result.tables.forEach(function (t, i) {
      var opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = (t.schema ? t.schema + '.' : '') + t.name + '（' + t.columns.length + ' 列）';
      el.tableSelect.appendChild(opt);
    });
    applyTable(0);
  }

  function showParseHint(table, dialect, warnCount, extra) {
    var parts = ['已识别 ' + table.columns.length + ' 列'];
    var dialectLabel = { mysql: 'MySQL', oracle: 'Oracle', postgresql: 'PostgreSQL' }[dialect];
    if (dialectLabel) parts.push('方言 ' + dialectLabel);
    if (table.primaryKeys.length) parts.push('主键 ' + table.primaryKeys.join('+'));
    if (table.uniques.length) parts.push('唯一约束 ' + table.uniques.length + ' 组');
    if (table.comment) parts.push('表注释「' + table.comment + '」');
    if (table.schema) parts.push('schema ' + table.schema);
    if (extra) parts.push(extra);
    setHint(el.parseHint, parts.join(' · ') + (warnCount ? ' · 有 ' + warnCount + ' 处未能解析' : ''),
      warnCount ? 'warn' : 'ok');
  }

  function applyTable(index) {
    if (!parsed || !parsed.tables[index]) return;
    var table = parsed.tables[index];
    var dialect = parsed.dialect;

    state.columns = table.columns.map(function (c) { return toColumn(c, dialect); });
    state.schema = table.schema || '';
    state.tableComment = table.comment || '';
    state.ddl = table.raw || '';
    state.sourceDialect = dialect;
    state.settings.tableName = table.name;
    if (dialect && dialect !== 'unknown') state.settings.dialect = dialect;

    showParseHint(table, dialect, table.warnings.length + parsed.warnings.length);

    syncFormFromState();
    renderColumns();
    updateVisibility();
    generate();
    save();
  }

  /* ------------------------------ 生成 ------------------------------ */

  function scheduleGenerate() {
    if (!state.settings.auto) return;
    clearTimeout(genTimer);
    genTimer = setTimeout(generate, 260);
  }

  function formatSize(len) {
    if (len < 1024) return len + ' 字符';
    if (len < 1024 * 1024) return (len / 1024).toFixed(1) + ' KB';
    return (len / 1024 / 1024).toFixed(2) + ' MB';
  }

  function generate() {
    clearTimeout(genTimer);
    var s = state.settings;
    var cols = state.columns.filter(function (c) { return c.enabled !== false && String(c.name).trim() !== ''; });

    if (!cols.length) {
      fullText = '';
      lastRows = 0;
      el.resultText.value = '';
      el.resultMeta.textContent = '';
      setHint(el.genHint, '请先识别 DDL 或添加列', 'warn');
      renderPreview({ columns: [], rows: [] });
      return;
    }

    var count = clamp(parseInt(s.count, 10) || 1, 1, MAX_ROWS);
    var t0 = Date.now();
    var gen = DataGen.generateRows(cols, count, { seed: s.seed });
    var ctx = {
      columns: gen.columns,
      rows: gen.rows,
      tableName: s.tableName || 't_demo',
      schema: state.schema,
      tableComment: state.tableComment,
      dialect: s.dialect,
      ddl: state.sourceDialect === s.dialect ? state.ddl : null,
      options: {
        batchSize: s.batchSize,
        transaction: s.transaction,
        truncate: s.truncate,
        createTable: s.createTable,
        quoteIdentifiers: s.quoteIdentifiers,
        oracleBatch: s.oracleBatch,
        header: s.header,
        delimiter: s.delimiter,
        pretty: true
      }
    };

    fullText = Fmt.build(s.format, ctx);
    lastRows = gen.rows.length;

    var shown = fullText;
    if (fullText.length > MAX_DISPLAY) {
      shown = fullText.slice(0, MAX_DISPLAY) +
        '\n\n-- 结果过大，这里只显示前 ' + MAX_DISPLAY + ' 个字符；完整内容请点「下载」或「复制」。';
    }
    el.resultText.value = shown;
    el.resultMeta.textContent = lastRows + ' 行 · ' + formatSize(fullText.length) + ' · ' + (Date.now() - t0) + ' ms';

    var msg = '';
    if (count > 20000) msg = '数据量较大，生成可能需要几秒';
    if (fullText.length > MAX_DISPLAY) msg = '结果已截断显示，完整内容请下载或复制';
    setHint(el.genHint, msg, msg ? 'warn' : '');

    renderPreview(gen);
  }

  function renderPreview(gen) {
    var table = el.previewTable;
    table.textContent = '';
    var thead = document.createElement('thead');
    var hr = document.createElement('tr');
    gen.columns.forEach(function (c) {
      var th = makeEl('th', null, c.name);
      th.title = (c.rawType || c.kind) + (c.comment ? ' · ' + c.comment : '');
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    gen.rows.slice(0, PREVIEW_ROWS).forEach(function (row) {
      var tr = document.createElement('tr');
      row.forEach(function (v) {
        var td = document.createElement('td');
        if (v === null || v === undefined) {
          td.className = 'null';
          td.textContent = 'NULL';
        } else {
          td.textContent = String(v);
        }
        td.title = td.textContent;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    el.previewHint.hidden = false;
    el.previewHint.textContent = gen.rows.length
      ? '共 ' + gen.rows.length + ' 行，这里只预览前 ' + Math.min(PREVIEW_ROWS, gen.rows.length) + ' 行。'
      : '暂无可预览的数据。';
  }

  /* ------------------------------ 表单同步 ------------------------------ */

  function fillSelect(select, items) {
    select.textContent = '';
    items.forEach(function (it) {
      var opt = document.createElement('option');
      opt.value = it.key;
      opt.textContent = it.label;
      select.appendChild(opt);
    });
  }

  var SETTING_FIELDS = [
    { id: 'optCount', key: 'count', type: 'number' },
    { id: 'optFormat', key: 'format', type: 'text' },
    { id: 'optDialect', key: 'dialect', type: 'text' },
    { id: 'optTable', key: 'tableName', type: 'text' },
    { id: 'optBatch', key: 'batchSize', type: 'number' },
    { id: 'optDelimiter', key: 'delimiter', type: 'text' },
    { id: 'optSeed', key: 'seed', type: 'text' },
    { id: 'optTransaction', key: 'transaction', type: 'bool' },
    { id: 'optCreateTable', key: 'createTable', type: 'bool' },
    { id: 'optTruncate', key: 'truncate', type: 'bool' },
    { id: 'optQuote', key: 'quoteIdentifiers', type: 'bool' },
    { id: 'optOracleBatch', key: 'oracleBatch', type: 'bool' },
    { id: 'optHeader', key: 'header', type: 'bool' },
    { id: 'optAuto', key: 'auto', type: 'bool' }
  ];

  function syncFormFromState() {
    SETTING_FIELDS.forEach(function (f) {
      var node = el[f.id];
      if (!node) return;
      var v = state.settings[f.key];
      if (f.type === 'bool') node.checked = !!v;
      else node.value = v == null ? '' : String(v);
    });
  }

  function readFormIntoState() {
    SETTING_FIELDS.forEach(function (f) {
      var node = el[f.id];
      if (!node) return;
      if (f.type === 'bool') state.settings[f.key] = node.checked;
      else if (f.type === 'number') state.settings[f.key] = Number(node.value);
      else state.settings[f.key] = node.value;
    });
  }

  function updateVisibility() {
    var fmt = state.settings.format;
    var dia = state.settings.dialect;
    var nodes = document.querySelectorAll('[data-when]');
    Array.prototype.forEach.call(nodes, function (node) {
      var keys = node.getAttribute('data-when').split(/\s+/);
      var show = keys.indexOf(fmt) >= 0;
      var d = node.getAttribute('data-dialect');
      if (show && d) show = d === dia;
      node.hidden = !show;
    });
  }

  /* ------------------------------ 复制 / 下载 ------------------------------ */

  function copyResult() {
    if (!fullText) {
      toast('还没有可复制的结果');
      return;
    }
    var done = function () { toast('已复制到剪贴板'); };
    var fallback = function () {
      var ta = el.resultText;
      ta.focus();
      ta.select();
      try {
        document.execCommand('copy');
        done();
      } catch (e) {
        toast('复制失败，请手动选中复制');
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(fullText).then(done, fallback);
    } else {
      fallback();
    }
  }

  function downloadResult() {
    if (!fullText) {
      toast('还没有可下载的结果');
      return;
    }
    var fmt = state.settings.format;
    var ext = Fmt.fileExtension(fmt);
    var name = (state.settings.tableName || 'data').replace(/[^\w.-]/g, '_') + '_' + lastRows + '.' + ext;
    var mime = fmt === 'json' ? 'application/json;charset=utf-8'
      : (fmt === 'xml' ? 'application/xml;charset=utf-8' : 'text/plain;charset=utf-8');
    var content = fmt === 'csv' ? '\uFEFF' + fullText : fullText;
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('已下载 ' + name);
  }

  /* ------------------------------ 事件绑定 ------------------------------ */

  function bindEvents() {
    el.btnParse.addEventListener('click', parseDdl);

    el.tableSelect.addEventListener('change', function () {
      applyTable(Number(el.tableSelect.value) || 0);
    });

    el.btnClearDdl.addEventListener('click', function () {
      el.ddlInput.value = '';
      parsed = null;
      el.tableSelect.textContent = '';
      setHint(el.parseHint, '', '');
      save();
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-sample]'), function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-sample');
        if (!SAMPLES[key]) return;
        el.ddlInput.value = SAMPLES[key];
        parseDdl();
      });
    });

    el.btnAddCol.addEventListener('click', function () {
      state.columns.push(blankColumn(state.columns.length));
      renderColumns();
      scheduleGenerate();
      save();
    });

    el.btnAutoRules.addEventListener('click', function () {
      state.columns.forEach(function (col) {
        col.rule = 'auto';
        col.params = {};
      });
      renderColumns();
      scheduleGenerate();
      save();
      toast('已全部改为自动推断');
    });

    el.btnClearCols.addEventListener('click', function () {
      state.columns = [];
      renderColumns();
      scheduleGenerate();
      save();
    });

    SETTING_FIELDS.forEach(function (f) {
      var node = el[f.id];
      if (!node) return;
      var evt = (f.type === 'bool' || node.tagName === 'SELECT') ? 'change' : 'input';
      node.addEventListener(evt, function () {
        readFormIntoState();
        updateVisibility();
        scheduleGenerate();
        save();
      });
    });

    el.btnGenerate.addEventListener('click', function () {
      readFormIntoState();
      generate();
      save();
    });

    el.btnCopy.addEventListener('click', copyResult);
    el.btnDownload.addEventListener('click', downloadResult);

    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (tab) {
      tab.addEventListener('click', function () {
        var view = tab.getAttribute('data-view');
        Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
          var active = t === tab;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        el.resultText.hidden = view !== 'text';
        el.previewWrap.hidden = view !== 'preview';
      });
    });

    el.btnReset.addEventListener('click', function () {
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
      state = {
        columns: [],
        schema: '',
        tableComment: '',
        ddl: '',
        sourceDialect: '',
        settings: Object.assign({}, DEFAULT_SETTINGS)
      };
      parsed = null;
      el.ddlInput.value = '';
      el.tableSelect.textContent = '';
      setHint(el.parseHint, '', '');
      var scroller = document.querySelector('.table-scroll');
      if (scroller) scroller.scrollLeft = 0;
      if (SAMPLES.mysql) {
        el.ddlInput.value = SAMPLES.mysql;
        parseDdl();
      } else {
        syncFormFromState();
        renderColumns();
        updateVisibility();
        generate();
      }
      toast('已恢复默认');
    });

    el.ddlInput.addEventListener('input', save);
  }

  /* ------------------------------ 启动 ------------------------------ */

  function init() {
    [
      'ddlInput', 'btnParse', 'btnClearDdl', 'tableSelect', 'parseHint',
      'colBody', 'colEmpty', 'btnAddCol', 'btnAutoRules', 'btnClearCols',
      'optCount', 'optFormat', 'optDialect', 'optTable', 'optBatch', 'optDelimiter', 'optSeed',
      'optTransaction', 'optCreateTable', 'optTruncate', 'optQuote', 'optOracleBatch', 'optHeader', 'optAuto',
      'btnGenerate', 'genHint', 'resultText', 'resultMeta', 'btnCopy', 'btnDownload',
      'previewWrap', 'previewTable', 'previewHint', 'btnReset', 'toast'
    ].forEach(function (id) {
      el[id] = $(id);
    });

    fillSelect(el.optFormat, Fmt.FORMATS);
    fillSelect(el.optDialect, Fmt.DIALECTS);

    bindEvents();

    var restored = load();
    if (!restored) {
      if (SAMPLES.mysql) el.ddlInput.value = SAMPLES.mysql;
      syncFormFromState();
      renderColumns();
      updateVisibility();
      if (el.ddlInput.value) {
        parseDdl();
        setHint(el.parseHint, el.parseHint.textContent + ' · 已载入示例，可粘贴自己的 DDL', 'ok');
      } else {
        generate();
      }
      return;
    }

    syncFormFromState();
    renderColumns();
    updateVisibility();
    generate();
    if (el.ddlInput.value.trim()) {
      var result = DdlParser.parse(el.ddlInput.value);
      parsed = result;
      el.tableSelect.textContent = '';
      var matched = null;
      result.tables.forEach(function (t, i) {
        var opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = (t.schema ? t.schema + '.' : '') + t.name + '（' + t.columns.length + ' 列）';
        el.tableSelect.appendChild(opt);
        if (t.name === state.settings.tableName) {
          el.tableSelect.value = String(i);
          matched = t;
        }
      });
      if (matched) {
        showParseHint(matched, result.dialect,
          matched.warnings.length + result.warnings.length, '已恢复上次配置');
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
