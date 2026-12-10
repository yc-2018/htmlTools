/*
 * 输出格式化器：SQL（MySQL / Oracle / PostgreSQL）以及 CSV / TXT / JSON / XML / Markdown。
 * 纯逻辑、不依赖 DOM，可在 Node 里 require 做单元测试。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DataFormatters = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DIALECTS = [
    { key: 'mysql', label: 'MySQL' },
    { key: 'oracle', label: 'Oracle' },
    { key: 'postgresql', label: 'PostgreSQL' }
  ];

  var FORMATS = [
    { key: 'sql', label: 'SQL' },
    { key: 'csv', label: 'CSV' },
    { key: 'txt', label: 'TXT' },
    { key: 'json', label: 'JSON' },
    { key: 'xml', label: 'XML' },
    { key: 'markdown', label: 'Markdown' }
  ];

  var DIALECT_LABEL = { mysql: 'MySQL', oracle: 'Oracle', postgresql: 'PostgreSQL' };

  /* ------------------------------ 基础工具 ------------------------------ */

  function isTruthy(v) {
    return /^(1|true|y|yes|t|on)$/i.test(String(v).trim());
  }

  function quoteIdent(dialect, name, opts) {
    var n = String(name == null ? '' : name);
    var need = !!(opts && opts.quoteIdentifiers);
    if (dialect === 'mysql') return need ? '`' + n.replace(/`/g, '``') + '`' : n;
    if (dialect === 'oracle') {
      if (!need) return n;
      // Oracle 未加引号的标识符会被转成大写，全大写标识符加引号没有意义
      if (/^[A-Z][A-Z0-9_$#]*$/.test(n)) return n;
      return '"' + n.replace(/"/g, '""') + '"';
    }
    if (need || /[A-Z]/.test(n) || /[^A-Za-z0-9_]/.test(n)) {
      return '"' + n.replace(/"/g, '""') + '"';
    }
    return n;
  }

  function tableRef(dialect, tableName, schema, opts) {
    var t = quoteIdent(dialect, tableName, opts);
    if (schema) return quoteIdent(dialect, schema, opts) + '.' + t;
    return t;
  }

  function escapeString(dialect, s) {
    var str = String(s);
    if (dialect === 'mysql') {
      // MySQL 默认开启反斜杠转义，需要双写
      return "'" + str.replace(/\\/g, '\\\\').replace(/'/g, "''") + "'";
    }
    return "'" + str.replace(/'/g, "''") + "'";
  }

  function toHex(str) {
    var bytes;
    if (typeof TextEncoder !== 'undefined') {
      bytes = new TextEncoder().encode(String(str));
    } else {
      bytes = [];
      for (var i = 0; i < str.length; i += 1) bytes.push(str.charCodeAt(i) & 255);
    }
    var out = '';
    for (var j = 0; j < bytes.length; j += 1) {
      out += (bytes[j] < 16 ? '0' : '') + bytes[j].toString(16);
    }
    return out || '00';
  }

  /* ------------------------------ 值格式化 ------------------------------ */

  function formatValue(dialect, col, value, opts) {
    if (value === null || value === undefined) return 'NULL';
    var kind = col.kind || 'string';
    var base = String(col.baseType || '').toLowerCase();

    if (kind === 'bool') {
      var truth = isTruthy(value);
      if (dialect === 'postgresql') return truth ? 'TRUE' : 'FALSE';
      return truth ? '1' : '0';
    }

    if (typeof value === 'number') {
      if (kind === 'decimal' && col.scale != null) return value.toFixed(col.scale);
      return String(value);
    }

    var s = String(value);

    if (kind === 'int' || kind === 'decimal') {
      if (/^-?\d+(\.\d+)?$/.test(s)) {
        if (kind === 'decimal' && col.scale != null && /^-?\d+$/.test(s)) {
          return Number(s).toFixed(col.scale);
        }
        return s;
      }
      return escapeString(dialect, s);
    }

    if (kind === 'date') {
      var d = s.slice(0, 10);
      if (dialect === 'oracle') return "TO_DATE('" + d + "','YYYY-MM-DD')";
      return "'" + d + "'";
    }

    if (kind === 'datetime') {
      if (dialect === 'oracle') {
        if (/timestamp/.test(base)) return "TO_TIMESTAMP('" + s + "','YYYY-MM-DD HH24:MI:SS')";
        return "TO_DATE('" + s + "','YYYY-MM-DD HH24:MI:SS')";
      }
      return "'" + s + "'";
    }

    if (kind === 'time') return "'" + s + "'";

    if (kind === 'blob') {
      var hex = toHex(s);
      if (dialect === 'mysql') return "X'" + hex + "'";
      if (dialect === 'postgresql') return "'\\x" + hex + "'::bytea";
      return "HEXTORAW('" + hex.toUpperCase() + "')";
    }

    if (kind === 'text' && dialect === 'oracle' && s.length > 4000) {
      return 'TO_CLOB(' + escapeString(dialect, s) + ')';
    }

    return escapeString(dialect, s);
  }

  function rowValues(dialect, columns, row, opts) {
    var out = [];
    for (var i = 0; i < columns.length; i += 1) {
      out.push(formatValue(dialect, columns[i], row[i], opts));
    }
    return out.join(', ');
  }

  /* ------------------------------ 建表语句 ------------------------------ */

  function mapType(dialect, col) {
    var base = String(col.baseType || '').toLowerCase();
    if (col.rawType && col.sourceDialect === dialect) return col.rawType;
    var len = col.length || 255;
    var scale = col.scale == null ? 2 : col.scale;
    var precision = col.precision || 18;

    switch (col.kind) {
      case 'int':
        if (dialect === 'oracle') return 'NUMBER(19)';
        return /small|tiny/.test(base) ? 'SMALLINT' : 'BIGINT';
      case 'decimal':
        if (dialect === 'oracle') return 'NUMBER(' + precision + ',' + scale + ')';
        return 'DECIMAL(' + precision + ',' + scale + ')';
      case 'bool':
        if (dialect === 'postgresql') return 'BOOLEAN';
        if (dialect === 'oracle') return 'NUMBER(1)';
        return 'TINYINT(1)';
      case 'date':
        return 'DATE';
      case 'datetime':
        if (dialect === 'oracle') return 'TIMESTAMP';
        if (dialect === 'mysql') return 'DATETIME';
        return 'TIMESTAMP';
      case 'time':
        return dialect === 'oracle' ? 'VARCHAR2(8)' : 'TIME';
      case 'uuid':
        if (dialect === 'mysql') return 'VARCHAR(36)';
        if (dialect === 'oracle') return 'VARCHAR2(36)';
        return 'UUID';
      case 'blob':
        if (dialect === 'postgresql') return 'BYTEA';
        if (dialect === 'oracle') return 'BLOB';
        return 'BLOB';
      case 'text':
        if (dialect === 'mysql') return 'TEXT';
        if (dialect === 'oracle') return 'CLOB';
        return 'TEXT';
      default:
        if (dialect === 'oracle') return 'VARCHAR2(' + len + ')';
        return 'VARCHAR(' + len + ')';
    }
  }

  function buildCreateTable(dialect, columns, ctx) {
    var opts = ctx.options || {};
    var lines = columns.map(function (col) {
      return '  ' + quoteIdent(dialect, col.name, opts) + ' ' + mapType(dialect, col) +
        (col.nullable === false ? ' NOT NULL' : '');
    });
    var pks = columns.filter(function (c) { return c.primaryKey; })
      .map(function (c) { return quoteIdent(dialect, c.name, opts); });
    if (pks.length) lines.push('  PRIMARY KEY (' + pks.join(', ') + ')');

    var tail = '';
    if (dialect === 'mysql' && ctx.tableComment) {
      tail = " COMMENT='" + String(ctx.tableComment).replace(/'/g, "''") + "'";
    }
    return 'CREATE TABLE ' + tableRef(dialect, ctx.tableName, ctx.schema, opts) + ' (\n' +
      lines.join(',\n') + '\n)' + tail + ';';
  }

  /* ------------------------------ INSERT ------------------------------ */

  function buildInsertStatements(dialect, ctx) {
    var opts = ctx.options || {};
    var columns = ctx.columns;
    var rows = ctx.rows;
    var colList = columns.map(function (c) { return quoteIdent(dialect, c.name, opts); }).join(', ');
    var table = tableRef(dialect, ctx.tableName, ctx.schema, opts);
    var batch = Math.max(1, parseInt(opts.batchSize, 10) || 1);
    var lines = [];

    if (dialect === 'oracle') {
      if (opts.oracleBatch && batch > 1) {
        for (var i = 0; i < rows.length; i += batch) {
          var chunk = rows.slice(i, i + batch);
          var parts = chunk.map(function (row) {
            return '  INTO ' + table + ' (' + colList + ') VALUES (' + rowValues(dialect, columns, row, opts) + ')';
          });
          lines.push('INSERT ALL\n' + parts.join('\n') + '\nSELECT 1 FROM DUAL;');
        }
      } else {
        rows.forEach(function (row) {
          lines.push('INSERT INTO ' + table + ' (' + colList + ') VALUES (' +
            rowValues(dialect, columns, row, opts) + ');');
        });
      }
      return lines;
    }

    for (var j = 0; j < rows.length; j += batch) {
      var group = rows.slice(j, j + batch);
      var values = group.map(function (row) {
        return '  (' + rowValues(dialect, columns, row, opts) + ')';
      });
      lines.push('INSERT INTO ' + table + ' (' + colList + ') VALUES\n' + values.join(',\n') + ';');
    }
    return lines;
  }

  function buildSql(ctx) {
    var opts = ctx.options || {};
    var dialect = ctx.dialect || 'mysql';
    var out = [];

    if (opts.header !== false) {
      out.push('-- 表：' + ctx.tableName + (ctx.tableComment ? '（' + ctx.tableComment + '）' : ''));
      out.push('-- 数据库：' + (DIALECT_LABEL[dialect] || dialect) + '，共 ' + ctx.rows.length + ' 条');
    }
    if (dialect === 'oracle') out.push('SET DEFINE OFF;');

    if (opts.createTable) {
      out.push(ctx.ddl ? String(ctx.ddl).trim() : buildCreateTable(dialect, ctx.columns, ctx));
      out.push('');
    }
    if (opts.truncate) {
      out.push('TRUNCATE TABLE ' + tableRef(dialect, ctx.tableName, ctx.schema, opts) + ';');
    }
    if (opts.transaction) {
      if (dialect === 'mysql') out.push('START TRANSACTION;');
      else if (dialect === 'postgresql') out.push('BEGIN;');
    }

    var statements = buildInsertStatements(dialect, ctx);
    for (var i = 0; i < statements.length; i += 1) out.push(statements[i]);

    if (opts.transaction) out.push('COMMIT;');
    return out.join('\n');
  }

  /* ------------------------------ 其他格式 ------------------------------ */

  function cellText(col, v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number' && col && col.kind === 'decimal' && col.scale != null) {
      return v.toFixed(col.scale);
    }
    return String(v);
  }

  function csvCell(text, sep) {
    var s = String(text == null ? '' : text);
    if (s.indexOf('"') >= 0 || s.indexOf(sep) >= 0 || /[\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function buildDelimited(ctx, sep, withHeader) {
    var lines = [];
    if (withHeader) {
      lines.push(ctx.columns.map(function (c) { return csvCell(c.name, sep); }).join(sep));
    }
    ctx.rows.forEach(function (row) {
      lines.push(row.map(function (v, i) {
        return csvCell(cellText(ctx.columns[i], v), sep);
      }).join(sep));
    });
    return lines.join('\n');
  }

  function buildJson(ctx) {
    var arr = ctx.rows.map(function (row) {
      var obj = {};
      ctx.columns.forEach(function (col, i) { obj[col.name] = row[i]; });
      return obj;
    });
    var pretty = ctx.options && ctx.options.pretty === false ? 0 : 2;
    return JSON.stringify(arr, null, pretty);
  }

  function xmlEscape(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildXml(ctx) {
    var rootName = String(ctx.tableName || 'rows').replace(/[^A-Za-z0-9_.-]/g, '_');
    if (!/^[A-Za-z_]/.test(rootName)) rootName = 't_' + rootName;
    var lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<' + rootName + '>'];
    ctx.rows.forEach(function (row) {
      lines.push('  <row>');
      ctx.columns.forEach(function (col, i) {
        var v = row[i];
        if (v === null || v === undefined) {
          lines.push('    <col name="' + xmlEscape(col.name) + '" nil="true"/>');
        } else {
          lines.push('    <col name="' + xmlEscape(col.name) + '">' + xmlEscape(cellText(col, v)) + '</col>');
        }
      });
      lines.push('  </row>');
    });
    lines.push('</' + rootName + '>');
    return lines.join('\n');
  }

  function mdCell(text) {
    return String(text == null ? '' : text).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  }

  function buildMarkdown(ctx) {
    var head = '| ' + ctx.columns.map(function (c) { return mdCell(c.name); }).join(' | ') + ' |';
    var sep = '| ' + ctx.columns.map(function () { return '---'; }).join(' | ') + ' |';
    var lines = [head, sep];
    ctx.rows.forEach(function (row) {
      lines.push('| ' + row.map(function (v, i) {
        return mdCell(cellText(ctx.columns[i], v));
      }).join(' | ') + ' |');
    });
    return lines.join('\n');
  }

  /* ------------------------------ 统一入口 ------------------------------ */

  /**
   * @param {string} format sql / csv / txt / json / xml / markdown
   * @param {Object} ctx { columns, rows, tableName, schema, tableComment, dialect, ddl, options }
   */
  function build(format, ctx) {
    var opts = ctx.options || {};
    switch (format) {
      case 'sql':
        return buildSql(ctx);
      case 'csv':
        return buildDelimited(ctx, opts.delimiter || ',', opts.header !== false);
      case 'txt':
        return buildDelimited(ctx, opts.delimiter || '\t', opts.header !== false);
      case 'json':
        return buildJson(ctx);
      case 'xml':
        return buildXml(ctx);
      case 'markdown':
        return buildMarkdown(ctx);
      default:
        return buildSql(ctx);
    }
  }

  function fileExtension(format) {
    if (format === 'sql') return 'sql';
    if (format === 'markdown') return 'md';
    return format;
  }

  return {
    DIALECTS: DIALECTS,
    FORMATS: FORMATS,
    build: build,
    buildSql: buildSql,
    buildCreateTable: buildCreateTable,
    formatValue: formatValue,
    quoteIdent: quoteIdent,
    escapeString: escapeString,
    mapType: mapType,
    fileExtension: fileExtension
  };
});
