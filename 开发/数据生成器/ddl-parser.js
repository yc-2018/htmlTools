/*
 * DDL 解析器：把 MySQL / Oracle / PostgreSQL 的 CREATE TABLE 语句解析成列结构。
 * 纯逻辑、不依赖 DOM，可直接在 Node 里 require 做单元测试。
 *
 * 解析产物：
 * {
 *   dialect: 'mysql' | 'oracle' | 'postgresql' | 'unknown',
 *   tables: [{
 *     name, schema, comment, raw,
 *     columns: [{
 *       name, rawType, baseType, length, precision, scale, unsigned,
 *       nullable, defaultValue, defaultIsString, autoIncrement, generated,
 *       primaryKey, unique, comment, enumValues, kind
 *     }],
 *     primaryKeys: [], uniques: [], warnings: []
 *   }],
 *   warnings: []
 * }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DdlParser = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 基础扫描工具
   * ------------------------------------------------------------------ */

  function isIdentStart(ch) {
    return /[A-Za-z_\u0080-\uFFFF]/.test(ch);
  }

  function isIdentChar(ch) {
    return /[A-Za-z0-9_$\u0080-\uFFFF]/.test(ch);
  }

  function skipSpace(text, i) {
    while (i < text.length && /\s/.test(text[i])) i += 1;
    return i;
  }

  function trim(s) {
    return String(s == null ? '' : s).trim();
  }

  /** 读取一段带引号的片段（字符串或带引号标识符），返回原文与去引号后的值 */
  function readQuoted(text, i) {
    var quote = text[i];
    var start = i;
    i += 1;
    while (i < text.length) {
      var ch = text[i];
      if (ch === '\\' && quote !== '`') {
        i += 2;
        continue;
      }
      if (ch === quote) {
        if (text[i + 1] === quote) {
          i += 2;
          continue;
        }
        i += 1;
        break;
      }
      i += 1;
    }
    var raw = text.slice(start, i);
    return { raw: raw, value: unquote(raw), next: i };
  }

  function unquote(raw) {
    if (!raw) return raw;
    var quote = raw.charAt(0);
    if (quote === '`' || quote === '"' || quote === "'") {
      var body = raw.slice(1, raw.length - 1);
      return body.replace(/\\(.)/g, '$1').split(quote + quote).join(quote);
    }
    if (quote === '[') return raw.slice(1, raw.length - 1);
    return raw;
  }

  /** 读取一个词（标识符或带引号标识符） */
  function readWord(text, i) {
    i = skipSpace(text, i);
    if (i >= text.length) return null;
    var ch = text[i];
    if (ch === '"' || ch === '`' || ch === '[') {
      var q = readQuoted(text, i);
      return { raw: q.raw, value: q.value, next: q.next, quoted: true };
    }
    if (!isIdentStart(ch)) return null;
    var start = i;
    while (i < text.length && isIdentChar(text[i])) i += 1;
    return { raw: text.slice(start, i), value: text.slice(start, i), next: i, quoted: false };
  }

  /** 读取 a.b.c 形式的限定名 */
  function readQualifiedName(text, i) {
    var parts = [];
    var pos = skipSpace(text, i);
    for (;;) {
      var w = readWord(text, pos);
      if (!w) break;
      parts.push({ value: w.value, quoted: w.quoted });
      pos = skipSpace(text, w.next);
      if (text[pos] === '.') {
        pos += 1;
        continue;
      }
      break;
    }
    return { parts: parts, next: pos };
  }

  /** 读取一对匹配的括号，返回内部文本 */
  function readParen(text, i) {
    if (text[i] !== '(') return null;
    var depth = 0;
    var start = i;
    while (i < text.length) {
      var ch = text[i];
      if (ch === "'" || ch === '"' || ch === '`') {
        i = readQuoted(text, i).next;
        continue;
      }
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          i += 1;
          break;
        }
      }
      i += 1;
    }
    return { inner: text.slice(start + 1, i - 1), next: i };
  }

  /** 按顶层分隔符切分（忽略括号与字符串内部的分隔符） */
  function splitTopLevel(text, sep) {
    var parts = [];
    var buf = '';
    var depth = 0;
    var i = 0;
    while (i < text.length) {
      var ch = text[i];
      if (ch === "'" || ch === '"' || ch === '`') {
        var q = readQuoted(text, i);
        buf += q.raw;
        i = q.next;
        continue;
      }
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      if (depth === 0 && text.substr(i, sep.length) === sep) {
        parts.push(buf);
        buf = '';
        i += sep.length;
        continue;
      }
      buf += ch;
      i += 1;
    }
    parts.push(buf);
    return parts;
  }

  /** 去掉 -- / # / 块注释，字符串内容原样保留 */
  function removeComments(sql) {
    var out = '';
    var i = 0;
    var n = sql.length;
    while (i < n) {
      var ch = sql[i];
      if (ch === "'" || ch === '"' || ch === '`') {
        var q = readQuoted(sql, i);
        out += q.raw;
        i = q.next;
        continue;
      }
      if (ch === '-' && sql[i + 1] === '-' && (i + 2 >= n || /\s/.test(sql[i + 2]))) {
        while (i < n && sql[i] !== '\n') i += 1;
        continue;
      }
      if (ch === '#') {
        while (i < n && sql[i] !== '\n') i += 1;
        continue;
      }
      if (ch === '/' && sql[i + 1] === '*') {
        i += 2;
        while (i < n && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
        i += 2;
        out += ' ';
        continue;
      }
      out += ch;
      i += 1;
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * 列定义解析
   * ------------------------------------------------------------------ */

  // 读取 default 表达式时，遇到这些词（顶层）就停止
  var DEFAULT_STOP = {
    NOT: 1, NULL: 1, PRIMARY: 1, UNIQUE: 1, KEY: 1, COMMENT: 1, AUTO_INCREMENT: 1,
    AUTOINCREMENT: 1, IDENTITY: 1, CHECK: 1, REFERENCES: 1, COLLATE: 1, CHARACTER: 1,
    CHARSET: 1, GENERATED: 1, ON: 1, AS: 1, CONSTRAINT: 1, ENABLE: 1, DISABLE: 1,
    DEFERRABLE: 1, VISIBLE: 1, INVISIBLE: 1, STORED: 1, VIRTUAL: 1, USING: 1,
    SRID: 1, ENCODE: 1, TABLESPACE: 1
  };

  function readDefaultExpr(text, i) {
    var start = i;
    var depth = 0;
    var buf = '';
    while (i < text.length) {
      var ch = text[i];
      if (ch === "'" || ch === '"' || ch === '`') {
        var q = readQuoted(text, i);
        buf += q.raw;
        i = q.next;
        continue;
      }
      if (ch === '(') {
        depth += 1;
        buf += ch;
        i += 1;
        continue;
      }
      if (ch === ')') {
        if (depth === 0) break;
        depth -= 1;
        buf += ch;
        i += 1;
        continue;
      }
      if (depth === 0 && /[A-Za-z_]/.test(ch)) {
        var w = readWord(text, i);
        if (w && DEFAULT_STOP[w.value.toUpperCase()]) break;
        buf += text.slice(i, w ? w.next : i + 1);
        i = w ? w.next : i + 1;
        continue;
      }
      if (depth === 0 && ch === ',') break;
      buf += ch;
      i += 1;
    }
    return { value: trim(buf), next: i, start: start };
  }

  /** 解析类型部分：baseType + 括号参数 + 常见后缀 */
  function readType(text, i) {
    var raw = '';
    var w = readWord(text, i);
    if (!w) return null;
    var base = w.value;
    raw += text.slice(i, w.next);
    i = w.next;

    // 读取括号参数
    var length = null;
    var precision = null;
    var scale = null;
    var p = skipSpace(text, i);
    if (text[p] === '(') {
      var paren = readParen(text, p);
      raw += text.slice(i, paren.next);
      i = paren.next;
      var args = splitTopLevel(paren.inner, ',').map(trim);
      var nums = args.map(function (a) {
        var m = /^(\d+)/.exec(a);
        return m ? parseInt(m[1], 10) : null;
      });
      if (nums.length === 1) {
        length = nums[0];
        precision = nums[0];
      } else if (nums.length >= 2) {
        precision = nums[0];
        scale = nums[1];
        length = nums[0];
      }
    }

    // 读取类型后缀（UNSIGNED / VARYING / PRECISION / WITH TIME ZONE / [] ...）
    for (;;) {
      var pos = skipSpace(text, i);
      if (text.substr(pos, 2) === '[]') {
        raw += text.slice(i, pos + 2);
        i = pos + 2;
        continue;
      }
      var nw = readWord(text, pos);
      if (!nw) break;
      var up = nw.value.toUpperCase();
      var isSuffix = up === 'UNSIGNED' || up === 'ZEROFILL' || up === 'VARYING' ||
        up === 'PRECISION' || up === 'BYTE' || up === 'CHAR' || up === 'LOCAL';
      var isTimeZone = (up === 'WITH' || up === 'WITHOUT') &&
        /^\s*TIME\s+ZONE/i.test(text.slice(nw.next));
      var isInterval = up === 'TO' && /^\s*(SECOND|DAY|MONTH|YEAR|HOUR|MINUTE)/i.test(text.slice(nw.next));
      if (!isSuffix && !isTimeZone && !isInterval) break;
      raw += text.slice(i, nw.next);
      base += ' ' + nw.value.toLowerCase();
      i = nw.next;
      if (isTimeZone || isInterval) {
        var tw = readWord(text, i);
        if (tw) {
          raw += text.slice(i, tw.next);
          base += ' ' + tw.value.toLowerCase();
          i = tw.next;
        }
        if (isTimeZone) {
          var zw = readWord(text, i);
          if (zw && /^ZONE$/i.test(zw.value)) {
            raw += text.slice(i, zw.next);
            base += ' ' + zw.value.toLowerCase();
            i = zw.next;
          }
        }
      }
    }

    return {
      rawType: trim(raw).replace(/\s+/g, ' '),
      baseType: base.toLowerCase(),
      length: length,
      precision: precision,
      scale: scale,
      unsigned: /\bunsigned\b/i.test(raw),
      next: i
    };
  }

  function parseCheckValues(checkText) {
    // 形如 col IN ('Y', 'N') 或 (col = 'Y' OR col = 'N')
    var out = [];
    var m = /([A-Za-z0-9_$#."`\[\]]+)\s+IN\s*\(([\s\S]*)\)/i.exec(checkText);
    if (m) {
      splitTopLevel(m[2], ',').forEach(function (v) {
        var t = trim(v);
        if (!t) return;
        out.push(unquote(t));
      });
      return { column: unquote(m[1]), values: out };
    }
    var re = /([A-Za-z0-9_$#."`\[\]]+)\s*=\s*('(?:[^']|'')*'|"(?:[^"]|"")*"|[^\s)]+)/gi;
    var mm;
    var cols = {};
    while ((mm = re.exec(checkText))) {
      cols[unquote(mm[1]).toLowerCase()] = 1;
      out.push(unquote(mm[2]));
    }
    var names = Object.keys(cols);
    return names.length === 1 ? { column: names[0], values: out } : null;
  }

  function parseColumnDef(def) {
    var col = {
      name: '',
      rawType: '',
      baseType: '',
      length: null,
      precision: null,
      scale: null,
      unsigned: false,
      nullable: true,
      defaultValue: null,
      defaultIsString: false,
      autoIncrement: false,
      generated: false,
      primaryKey: false,
      unique: false,
      comment: '',
      enumValues: [],
      checkValues: [],
      kind: 'string',
      raw: def
    };

    var i = 0;
    var nameRes = readWord(def, i);
    if (!nameRes) return null;
    col.name = nameRes.value;
    i = nameRes.next;

    var typeRes = readType(def, i);
    if (!typeRes) return null;
    col.rawType = typeRes.rawType;
    col.baseType = typeRes.baseType;
    col.length = typeRes.length;
    col.precision = typeRes.precision;
    col.scale = typeRes.scale;
    col.unsigned = typeRes.unsigned;
    i = typeRes.next;

    // 属性扫描
    var guard = 0;
    while (i < def.length && guard < 200) {
      guard += 1;
      i = skipSpace(def, i);
      if (i >= def.length) break;
      var w = readWord(def, i);
      if (!w) {
        i += 1;
        continue;
      }
      var up = w.value.toUpperCase();
      var next = skipSpace(def, w.next);

      if (up === 'NOT') {
        var nw = readWord(def, next);
        if (nw && /^NULL$/i.test(nw.value)) {
          col.nullable = false;
          i = nw.next;
        } else {
          i = w.next;
        }
        continue;
      }
      if (up === 'NULL') {
        col.nullable = true;
        i = w.next;
        continue;
      }
      if (up === 'DEFAULT') {
        var d = readDefaultExpr(def, next);
        col.defaultValue = d.value;
        col.defaultIsString = /^'/.test(d.value);
        i = d.next;
        continue;
      }
      if (up === 'PRIMARY') {
        var kw = readWord(def, next);
        col.primaryKey = true;
        col.nullable = false;
        i = kw ? kw.next : w.next;
        continue;
      }
      if (up === 'UNIQUE') {
        col.unique = true;
        i = w.next;
        var uk = readWord(def, next);
        if (uk && /^(KEY|INDEX)$/i.test(uk.value)) i = uk.next;
        continue;
      }
      if (up === 'COMMENT') {
        var cp = skipSpace(def, w.next);
        if (def[cp] === "'" || def[cp] === '"') {
          var cq = readQuoted(def, cp);
          col.comment = cq.value;
          i = cq.next;
        } else {
          i = w.next;
        }
        continue;
      }
      if (up === 'AUTO_INCREMENT' || up === 'AUTOINCREMENT') {
        col.autoIncrement = true;
        i = w.next;
        continue;
      }
      if (up === 'IDENTITY') {
        col.autoIncrement = true;
        i = w.next;
        var ip = skipSpace(def, i);
        if (def[ip] === '(') {
          var ipr = readParen(def, ip);
          i = ipr.next;
        }
        continue;
      }
      if (up === 'GENERATED') {
        // GENERATED ALWAYS AS IDENTITY / GENERATED ALWAYS AS (expr) STORED
        var rest = def.slice(w.next);
        if (/^\s*(?:ALWAYS|BY\s+DEFAULT)?\s*AS\s+IDENTITY/i.test(rest)) {
          col.autoIncrement = true;
        } else if (/^\s*(?:ALWAYS|BY\s+DEFAULT)?\s*AS\s*\(/i.test(rest)) {
          col.generated = true;
        }
        i = w.next;
        continue;
      }
      if (up === 'AS') {
        var ap = skipSpace(def, next);
        if (def[ap] === '(') {
          var apr = readParen(def, ap);
          col.generated = true;
          i = apr.next;
        } else {
          var aw = readWord(def, next);
          if (aw && /^IDENTITY$/i.test(aw.value)) col.autoIncrement = true;
          i = aw ? aw.next : w.next;
        }
        continue;
      }
      if (up === 'CHECK') {
        var kp = skipSpace(def, next);
        if (def[kp] === '(') {
          var kpr = readParen(def, kp);
          var parsed = parseCheckValues(kpr.inner);
          if (parsed && parsed.values.length) col.checkValues = parsed.values;
          i = kpr.next;
        } else {
          i = w.next;
        }
        continue;
      }
      if (up === 'REFERENCES') {
        // 跳过外键定义
        var rp = skipSpace(def, next);
        var rq = readQualifiedName(def, rp);
        i = rq.next;
        var rp2 = skipSpace(def, i);
        if (def[rp2] === '(') {
          var rpr = readParen(def, rp2);
          i = rpr.next;
        }
        continue;
      }
      if (up === 'COLLATE' || up === 'CHARACTER' || up === 'CHARSET' || up === 'ENCODE' ||
        up === 'TABLESPACE' || up === 'USING' || up === 'SRID' || up === 'STORAGE' ||
        up === 'COMPRESSION' || up === 'ENCODING') {
        i = w.next;
        var extra = readWord(def, next);
        if (extra) {
          i = extra.next;
          if (/^CHARACTER$/i.test(w.value) && /^SET$/i.test(extra.value)) {
            var cs = readWord(def, i);
            if (cs) i = cs.next;
          }
        }
        continue;
      }
      if (up === 'ON') {
        // ON UPDATE CURRENT_TIMESTAMP / ON DELETE CASCADE
        i = w.next;
        var ow = readWord(def, next);
        if (ow) {
          i = ow.next;
          var ow2 = readWord(def, i);
          if (ow2) {
            i = ow2.next;
            var op = skipSpace(def, i);
            if (def[op] === '(') i = readParen(def, op).next;
          }
        }
        continue;
      }
      // 其余未知标记（CONSTRAINT / ENABLE / STORED / VISIBLE ...）直接跳过
      i = w.next;
    }

    return col;
  }

  function isTableConstraint(def) {
    return /^(?:CONSTRAINT\b|PRIMARY\s+KEY\b|UNIQUE\s+(?:KEY|INDEX)\b|FOREIGN\s+KEY\b|INDEX\b|CHECK\s*\(|EXCLUDE\b|FULLTEXT\b|SPATIAL\b|PERIOD\b|UNIQUE\s*\()/i.test(def) ||
      /^(?:KEY|UNIQUE)\s+(?:[A-Za-z0-9_$"`\[\].]+\s*)?\(/i.test(def) ||
      /^(?:KEY|UNIQUE)\s+[A-Za-z0-9_$"`\[\].]+\s*\(/i.test(def);
  }

  function readNameList(inner) {
    return splitTopLevel(inner, ',').map(function (part) {
      var w = readWord(part, 0);
      return w ? w.value : trim(part);
    }).filter(Boolean);
  }

  function parseTableConstraint(def, table) {
    var m = /(?:PRIMARY\s+KEY|UNIQUE(?:\s+(?:KEY|INDEX))?)\s*(?:[A-Za-z0-9_$"`\[\].]+\s*)?\(([\s\S]*)\)/i.exec(def);
    if (m) {
      var cols = readNameList(m[1]);
      if (/PRIMARY\s+KEY/i.test(def)) {
        table.primaryKeys = table.primaryKeys.concat(cols);
      } else {
        table.uniques.push(cols);
      }
      return;
    }
    var cm = /CHECK\s*\(([\s\S]*)\)/i.exec(def);
    if (cm) {
      var parsed = parseCheckValues(cm[1]);
      if (parsed && parsed.values.length) {
        table.checks.push({ column: parsed.column, values: parsed.values });
      }
      return;
    }
    var fm = /FOREIGN\s+KEY\s*\(([\s\S]*?)\)\s*REFERENCES\s+([A-Za-z0-9_$"`\[\].]+)/i.exec(def);
    if (fm) {
      table.foreignKeys.push({ columns: readNameList(fm[1]), refTable: fm[2] });
    }
  }

  /* ------------------------------------------------------------------ *
   * 注释枚举提取 / 类型归类 / 规则推断
   * ------------------------------------------------------------------ */

  function extractEnumFromComment(comment) {
    if (!comment) return [];
    var text = String(comment).replace(/\s+/g, ' ').trim();
    var idx = text.search(/[:：]/);
    var body = idx >= 0 ? text.slice(idx + 1) : text;
    var re = /([A-Za-z0-9_#.-]{1,24})\s*(?:[（(【\[][^）)】\]]{0,30}[）)】\]]|\s*[-—=~:：]\s*[^\s、,，;；]{1,20}|\s*[\u4e00-\u9fa5]{1,12})/g;
    var out = [];
    var seen = {};
    var m;
    while ((m = re.exec(body))) {
      var code = m[1];
      if (/^[\u4e00-\u9fa5]+$/.test(code)) continue;
      var key = code.toUpperCase();
      if (seen[key]) continue;
      seen[key] = 1;
      out.push(code);
    }
    return out.length >= 2 ? out : [];
  }

  function classify(col) {
    var t = (col.baseType || '').toLowerCase();
    var len = col.length;
    switch (t) {
      case 'tinyint':
        // MySQL 里 tinyint(1) 惯例当布尔用
        return len === 1 ? 'bool' : 'int';
      case 'smallint': case 'mediumint': case 'int': case 'integer':
      case 'bigint': case 'int2': case 'int4': case 'int8': case 'serial': case 'bigserial':
      case 'smallserial': case 'serial2': case 'serial4': case 'serial8': case 'year':
        return 'int';
      case 'bit':
        return len === 1 ? 'bool' : 'int';
      case 'bool': case 'boolean':
        return 'bool';
      case 'decimal': case 'numeric': case 'dec': case 'fixed': case 'float': case 'double':
      case 'double precision': case 'real': case 'money': case 'smallmoney': case 'float4':
      case 'float8':
        return 'decimal';
      case 'number':
        if (col.scale === null && col.precision !== null) return 'int';
        if (col.scale === 0) return 'int';
        return 'decimal';
      case 'char': case 'varchar': case 'varchar2': case 'nvarchar': case 'nvarchar2':
      case 'nchar': case 'character': case 'character varying': case 'bpchar': case 'string':
      case 'enum': case 'set':
        return 'string';
      case 'text': case 'tinytext': case 'mediumtext': case 'longtext': case 'clob':
      case 'nclob': case 'xml': case 'json': case 'jsonb': case 'tsvector':
        return 'text';
      case 'date':
        return 'date';
      case 'datetime': case 'datetime2': case 'smalldatetime': case 'timestamp':
      case 'timestamptz': case 'timestamp with time zone': case 'timestamp without time zone':
      case 'timestamp with local time zone':
        return 'datetime';
      case 'time': case 'timetz': case 'time with time zone': case 'time without time zone':
        return 'time';
      case 'uuid': case 'uniqueidentifier':
        return 'uuid';
      case 'blob': case 'tinyblob': case 'mediumblob': case 'longblob': case 'binary':
      case 'varbinary': case 'bytea': case 'raw': case 'long raw': case 'image': case 'bfile':
        return 'blob';
      default:
        if (/int|serial/.test(t)) return 'int';
        if (/char|string|text|clob|json|xml/.test(t)) return 'string';
        if (/time/.test(t)) return 'datetime';
        if (/date/.test(t)) return 'date';
        if (/num|dec|float|double|real|money/.test(t)) return 'decimal';
        return 'string';
    }
  }

  function intRange(col) {
    var t = (col.baseType || '').toLowerCase();
    var unsigned = col.unsigned;
    if (t === 'tinyint') return unsigned ? [0, 255] : [-128, 127];
    if (t === 'smallint' || t === 'int2' || t === 'smallserial' || t === 'serial2') return [0, 32767];
    if (t === 'mediumint') return [0, 8388607];
    if (t === 'bit') return [0, 1];
    if (t === 'bigint' || t === 'int8' || t === 'bigserial' || t === 'serial8') return [1, 9999999999];
    return [1, 100000];
  }

  /** 根据列名 / 类型 / 注释推断默认生成规则 */
  function suggestRule(col) {
    var name = String(col.name || '').toLowerCase();
    var kind = col.kind;
    var params = {};

    if (col.enumValues && col.enumValues.length >= 2) {
      return { rule: 'enum', params: { values: col.enumValues.join(',') } };
    }
    if (col.primaryKey) {
      if (kind === 'int') return { rule: 'increment', params: { start: 1, step: 1 } };
      if (kind === 'uuid') return { rule: 'uuid', params: params };
      if (kind === 'string' && (col.length === null || col.length >= 32)) return { rule: 'uuid', params: params };
      return { rule: 'code', params: { prefix: 'C', start: 1, length: 8 } };
    }
    if (kind === 'uuid') return { rule: 'uuid', params: params };
    if (kind === 'bool') return { rule: 'boolean', params: { trueValue: '1', falseValue: '0' } };
    if (kind === 'datetime') return { rule: 'dateTime', params: params };
    if (kind === 'date') return { rule: 'date', params: params };
    if (kind === 'time') return { rule: 'time', params: params };
    if (kind === 'blob') return { rule: 'null', params: params };

    var has = function (re) { return re.test(name); };

    if (has(/(^|_)(email|mail|email_address)($|_)/)) return { rule: 'email', params: params };
    if (has(/(^|_)(mobile|phone|cellphone|cell|telephone)($|_)/)) return { rule: 'phone', params: params };
    if (has(/(^|_)(tel|landline)($|_)/)) return { rule: 'tel', params: params };
    if (has(/(^|_)(id_card|idcard|identity_no|id_no|idnum)($|_)/)) return { rule: 'idCard', params: params };
    if (has(/(^|_)(address|addr|address_detail)($|_)/)) return { rule: 'address', params: params };
    if (has(/(^|_)(ip|ip_addr|client_ip|server_ip)($|_)/)) return { rule: 'ip', params: params };
    if (has(/(^|_)(url|link|href|website|homepage)($|_)/)) return { rule: 'url', params: params };
    if (has(/(^|_)(gender|sex)($|_)/)) return { rule: 'gender', params: { values: '男,女' } };
    if (has(/(^|_)(age)($|_)/)) return { rule: 'int', params: { min: 18, max: 70 } };
    if (has(/(^|_)(latitude|lat|lng|lon|longitude)($|_)/)) return { rule: 'decimal', params: { min: -180, max: 180, scale: 6 } };
    if (has(/(^|_)(version|revision)($|_)/)) return { rule: 'int', params: { min: 1, max: 10 } };
    if (has(/(^|_)(name|username|user_name|real_name|nickname|nick_name|cn_name|full_name|contact_name)($|_)/)) {
      return { rule: /(^|_)(en|english|first_name|last_name|given_name)($|_)/.test(name)
        ? 'enName' : 'cnName', params: params };
    }
    if (has(/(^|_)(creator_name|updator_name|update_name|create_name|operator_name|modifier_name)($|_)/)) {
      return { rule: 'cnName', params: params };
    }
    if (has(/(^|_)(created_by|updated_by|update_by|create_by|creator_by|modifier|operator|.*_by|.*_user)($|_)/)) {
      return { rule: 'code', params: { prefix: 'U', start: 1, length: 8 } };
    }
    if (has(/(^|_)(is_[a-z0-9]+|has_[a-z0-9]+|flag|enable|enabled|deleted|active|valid)($|_)/)) {
      var boolVals = (kind === 'int' || kind === 'bool')
        ? { trueValue: '1', falseValue: '0' }
        : { trueValue: 'Y', falseValue: 'N' };
      return { rule: 'boolean', params: boolVals };
    }
    if (has(/(^|_)(status|state|type|category|kind|level|grade|channel|source|mode)($|_)/)) {
      var numeric = kind === 'int' || kind === 'decimal';
      return { rule: 'string', params: { length: 8, charset: numeric ? 'digits' : 'upper' } };
    }
    if (has(/(^|_)(price|cost|fee|money|amount|amt|weight|volume|rate|ratio|balance|salary)($|_)/)) {
      return { rule: 'decimal', params: { min: 0, max: 10000, scale: col.scale == null ? 2 : col.scale } };
    }
    if (has(/(^|_)(qty|count|num|quantity|total|available|frozen|intransit|stock)($|_)/)) {
      return kind === 'decimal'
        ? { rule: 'decimal', params: { min: 0, max: 1000, scale: col.scale == null ? 3 : col.scale } }
        : { rule: 'int', params: { min: 0, max: 1000 } };
    }
    if (has(/(^|_)(code|no|sn|serial|batch|barcode|bar_code|sequence|seq|order_no)($|_)/)) {
      return { rule: 'code', params: { prefix: '', start: 1, length: 10 } };
    }
    if (has(/(^|_)(remark|remarks|desc|description|note|notes|comment|memo|content|detail|reason|remark_text)($|_)/)) {
      return { rule: 'text', params: { minLength: 6, maxLength: 40 } };
    }
    if (has(/(^|_)(province|city|district|country|region|street)($|_)/)) {
      return { rule: 'cnText', params: params };
    }
    if (has(/(^|_)(id|ids|.*_id)($|_)/)) {
      if (kind === 'int') {
        var r = intRange(col);
        return { rule: 'int', params: { min: r[0], max: Math.min(r[1], 100000) } };
      }
      // 字符串型的 id（如 varchar 存的用户 id）用数字序号，避免生成非数字内容
      return { rule: 'code', params: { prefix: '', start: 1, length: 10 } };
    }

    if (kind === 'int') {
      var range = intRange(col);
      return { rule: 'int', params: { min: range[0], max: Math.min(range[1], 100000) } };
    }
    if (kind === 'decimal') {
      return { rule: 'decimal', params: { min: 0, max: 10000, scale: col.scale == null ? 2 : col.scale } };
    }
    if (kind === 'text') return { rule: 'text', params: { minLength: 10, maxLength: 120 } };
    if (kind === 'string') {
      var maxLen = col.length ? Math.min(col.length, 16) : 16;
      return { rule: 'string', params: { length: Math.max(1, maxLen), charset: 'alnum' } };
    }
    return { rule: 'string', params: { length: 12, charset: 'alnum' } };
  }

  /* ------------------------------------------------------------------ *
   * 方言检测
   * ------------------------------------------------------------------ */

  function detectDialect(sql, tables) {
    var s = sql;
    var score = { mysql: 0, oracle: 0, postgresql: 0 };
    if (/`/.test(s)) score.mysql += 3;
    if (/\bENGINE\s*=/i.test(s)) score.mysql += 3;
    if (/\bAUTO_INCREMENT\b/i.test(s)) score.mysql += 3;
    if (/\bROW_FORMAT\b/i.test(s)) score.mysql += 2;
    if (/\bUNSIGNED\b/i.test(s)) score.mysql += 2;
    if (/\btinyint\b|\bmediumint\b|\bdatetime\b/i.test(s)) score.mysql += 1;
    if (/\bVARCHAR2\b/i.test(s)) score.oracle += 4;
    if (/\bNUMBER\s*\(/i.test(s)) score.oracle += 2;
    if (/\bSYSDATE\b/i.test(s)) score.oracle += 2;
    if (/\bCLOB\b/i.test(s)) score.oracle += 1;
    if (/^\s*\/\s*$/m.test(s)) score.oracle += 2;
    if (/\bTABLESPACE\b/i.test(s)) score.oracle += 1;
    if (/\bbigserial\b|\bserial\b|\bsmallserial\b/i.test(s)) score.postgresql += 3;
    if (/\btimestamptz\b|\bjsonb\b|\bbytea\b|\btext\[\]/i.test(s)) score.postgresql += 3;
    if (/::\s*(text|int|bigint|timestamp|jsonb)/i.test(s)) score.postgresql += 2;
    if (/\bWITH\s+TIME\s+ZONE\b/i.test(s)) score.postgresql += 1;
    if (/\bOWNED\s+BY\b|\bINHERITS\b/i.test(s)) score.postgresql += 1;
    var best = 'unknown';
    var max = 2;
    Object.keys(score).forEach(function (k) {
      if (score[k] > max) {
        max = score[k];
        best = k;
      }
    });
    return best;
  }

  /* ------------------------------------------------------------------ *
   * 主入口
   * ------------------------------------------------------------------ */

  function parse(sql) {
    var result = { dialect: 'unknown', tables: [], warnings: [] };
    if (!sql || !String(sql).trim()) return result;

    var clean = removeComments(String(sql)).replace(/^[ \t]*\/[ \t]*$/gm, ';');
    var statements = splitTopLevel(clean, ';').map(trim).filter(Boolean);
    var index = {};

    statements.forEach(function (stmt) {
      var m = /^\s*CREATE\s+(?:(?:GLOBAL|LOCAL)\s+)?(?:(?:TEMPORARY|TEMP|UNLOGGED|LOGGED)\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?/i.exec(stmt);
      if (!m) return;
      var pos = m[0].length;
      var nameRes = readQualifiedName(stmt, pos);
      if (!nameRes.parts.length) {
        result.warnings.push('未能识别表名：' + stmt.slice(0, 60));
        return;
      }
      var parts = nameRes.parts.map(function (p) { return p.value; });
      var table = {
        name: parts[parts.length - 1],
        schema: parts.length > 1 ? parts[parts.length - 2] : '',
        comment: '',
        columns: [],
        primaryKeys: [],
        uniques: [],
        checks: [],
        foreignKeys: [],
        warnings: [],
        raw: stmt
      };
      var p = skipSpace(stmt, nameRes.next);
      if (stmt[p] !== '(') {
        result.warnings.push('表 ' + table.name + ' 未找到列定义括号（可能是 CREATE TABLE AS SELECT）');
        return;
      }
      var body = readParen(stmt, p);
      var tail = stmt.slice(body.next);
      var cm = /\bCOMMENT\s*=?\s*('(?:[^']|'')*')/i.exec(tail);
      if (cm) table.comment = unquote(cm[1]);

      splitTopLevel(body.inner, ',').forEach(function (def) {
        var d = trim(def);
        if (!d) return;
        if (isTableConstraint(d)) {
          parseTableConstraint(d, table);
          return;
        }
        var col = parseColumnDef(d);
        if (col) {
          table.columns.push(col);
        } else {
          table.warnings.push('无法解析：' + d.slice(0, 60));
        }
      });

      result.tables.push(table);
      index[table.name.toLowerCase()] = table;
    });

    // COMMENT ON TABLE / COLUMN
    statements.forEach(function (stmt) {
      var m = /^COMMENT\s+ON\s+(TABLE|COLUMN)\s+/i.exec(stmt);
      if (!m) return;
      var nm = readQualifiedName(stmt, m[0].length);
      if (!nm.parts.length) return;
      var rest = stmt.slice(nm.next);
      var im = /^\s*IS\s+('(?:[^']|'')*'|"(?:[^"]|"")*")/i.exec(rest);
      if (!im) return;
      var text = unquote(im[1]);
      var names = nm.parts.map(function (p) { return p.value; });
      var isColumn = m[1].toUpperCase() === 'COLUMN';
      if (isColumn) {
        if (names.length < 2) return;
        var tName = names[names.length - 2];
        var cName = names[names.length - 1];
        var tb = index[String(tName).toLowerCase()];
        if (!tb) return;
        tb.columns.forEach(function (c) {
          if (String(c.name).toLowerCase() === String(cName).toLowerCase()) c.comment = text;
        });
      } else {
        var t = index[String(names[names.length - 1]).toLowerCase()];
        if (t) t.comment = text;
      }
    });

    // ALTER TABLE ... ADD CONSTRAINT ... PRIMARY KEY / UNIQUE
    statements.forEach(function (stmt) {
      var m = /^ALTER\s+TABLE\s+(?:ONLY\s+)?/i.exec(stmt);
      if (!m) return;
      var nm = readQualifiedName(stmt, m[0].length);
      if (!nm.parts.length) return;
      var names = nm.parts.map(function (p) { return p.value; });
      var tb = index[String(names[names.length - 1]).toLowerCase()];
      if (!tb) return;
      var pk = /ADD\s+(?:CONSTRAINT\s+\S+\s+)?PRIMARY\s+KEY\s*\(([\s\S]*?)\)/i.exec(stmt);
      if (pk) {
        tb.primaryKeys = tb.primaryKeys.concat(readNameList(pk[1]));
        return;
      }
      var uq = /ADD\s+(?:CONSTRAINT\s+\S+\s+)?UNIQUE\s*\(([\s\S]*?)\)/i.exec(stmt);
      if (uq) {
        tb.uniques.push(readNameList(uq[1]));
        return;
      }
      var ck = /ADD\s+(?:CONSTRAINT\s+\S+\s+)?CHECK\s*\(([\s\S]*)\)\s*;?\s*$/i.exec(stmt);
      if (ck) {
        var parsed = parseCheckValues(ck[1]);
        if (parsed && parsed.values.length) tb.checks.push({ column: parsed.column, values: parsed.values });
      }
    });

    // 后处理：主键 / 唯一 / 枚举 / 类型
    result.tables.forEach(function (table) {
      var pkLower = table.primaryKeys.map(function (c) { return String(c).toLowerCase(); });
      var uniqLower = {};
      table.uniques.forEach(function (cols) {
        if (cols.length === 1) uniqLower[String(cols[0]).toLowerCase()] = 1;
      });
      table.columns.forEach(function (col) {
        var lower = String(col.name).toLowerCase();
        if (col.primaryKey && pkLower.indexOf(lower) < 0) {
          table.primaryKeys.push(col.name);
          pkLower.push(lower);
        }
        if (/^(?:big|small)?serial\d*$/.test(col.baseType || '')) col.autoIncrement = true;
        if (pkLower.indexOf(lower) >= 0) {
          col.primaryKey = true;
          col.nullable = false;
        }
        if (uniqLower[lower]) col.unique = true;
        col.kind = classify(col);

        var values = [];
        if (col.checkValues && col.checkValues.length) values = col.checkValues.slice();
        table.checks.forEach(function (ck) {
          if (ck.column && String(ck.column).toLowerCase() === lower) {
            values = values.concat(ck.values);
          }
        });
        if (!values.length) values = extractEnumFromComment(col.comment);
        if (!values.length && col.defaultIsString && col.defaultValue) {
          var dv = unquote(col.defaultValue);
          if (dv !== '' && dv.length <= 24) values = [dv];
        }
        var seen = {};
        col.enumValues = values.filter(function (v) {
          var k = String(v);
          if (seen[k]) return false;
          seen[k] = 1;
          return true;
        });
      });
    });

    result.dialect = detectDialect(String(sql), result.tables);
    return result;
  }

  return {
    parse: parse,
    classify: classify,
    suggestRule: suggestRule,
    extractEnumFromComment: extractEnumFromComment,
    removeComments: removeComments
  };
});
