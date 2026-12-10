/*
 * 数据生成引擎：根据「列 + 规则」产出模拟数据。
 * 纯逻辑、不依赖 DOM，可在 Node 里 require 做单元测试。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DataGen = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------ 随机源 ------------------------------ */

  function createRandom(seed) {
    var a = (Number(seed) >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function intBetween(rand, min, max) {
    if (max < min) { var t = min; min = max; max = t; }
    return Math.floor(rand() * (max - min + 1)) + min;
  }

  function pick(rand, arr) {
    return arr[Math.floor(rand() * arr.length)];
  }

  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }

  function pad(n, len) {
    var s = String(n);
    while (s.length < len) s = '0' + s;
    return s;
  }

  /* ------------------------------ 词库 ------------------------------ */

  var CN_SURNAMES = ('王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤').split('');
  var CN_GIVEN = ('伟芳娜敏静丽强磊军洋勇艳杰娟涛明超秀兰霞平刚桂英华建文辉红玉兰飞鑫波斌宇浩凯健俊帆帅旭宁龙林欢佳嘉琪琳雪梅莉颖倩慧婷玲丹萍燕彬鹏程远航瑞祥诚信义礼智勇勤俭德福禄寿喜财宝贵荣华兴旺发达成功胜利光耀祖先后代子孙春秋冬夏晨曦阳光风雨雷电山川河海湖泊森林草原花鸟虫鱼金银铜铁锡铅玉石珠宝石剑刀枪弓箭车马船飞机火箭卫星电脑网络数据信息系统平台中心总部基地园区工厂商店超市学校医院银行保险证券基金股票期货房产地产房屋楼房租售买卖价格费用收入支出成本利润税收工资奖金补贴福利待遇保障服务管理运营维护支持帮助救援维修保养检测监控测试评估分析设计开发实施部署上线下线升级更新迭代优化重构').split('');
  var EN_FIRST = ['James', 'Mary', 'John', 'Patricia', 'Robert', 'Jennifer', 'Michael', 'Linda', 'David', 'Elizabeth',
    'William', 'Barbara', 'Richard', 'Susan', 'Joseph', 'Jessica', 'Thomas', 'Sarah', 'Charles', 'Karen',
    'Daniel', 'Nancy', 'Matthew', 'Lisa', 'Anthony', 'Betty', 'Mark', 'Margaret', 'Donald', 'Sandra',
    'Steven', 'Ashley', 'Paul', 'Kimberly', 'Andrew', 'Emily', 'Joshua', 'Donna', 'Kenneth', 'Michelle'];
  var EN_LAST = ['Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis', 'Rodriguez', 'Martinez',
    'Hernandez', 'Lopez', 'Gonzalez', 'Wilson', 'Anderson', 'Thomas', 'Taylor', 'Moore', 'Jackson', 'Martin',
    'Lee', 'Perez', 'Thompson', 'White', 'Harris', 'Sanchez', 'Clark', 'Ramirez', 'Lewis', 'Robinson'];
  var PROVINCES = ['北京市', '上海市', '广东省', '浙江省', '江苏省', '山东省', '四川省', '湖北省', '湖南省', '河南省',
    '河北省', '福建省', '安徽省', '陕西省', '辽宁省', '重庆市', '江西省', '云南省', '广西壮族自治区', '贵州省'];
  var CITIES = ['北京', '上海', '广州', '深圳', '杭州', '南京', '苏州', '成都', '武汉', '长沙',
    '郑州', '青岛', '济南', '厦门', '福州', '合肥', '西安', '沈阳', '大连', '重庆',
    '南昌', '昆明', '南宁', '贵阳', '天津', '石家庄', '太原', '兰州', '乌鲁木齐', '哈尔滨'];
  var DISTRICTS = ['朝阳区', '海淀区', '浦东新区', '南山区', '福田区', '西湖区', '鼓楼区', '高新区', '天河区', '越秀区',
    '江干区', '滨江区', '玄武区', '工业园区', '金牛区', '武侯区', '洪山区', '江汉区', '岳麓区', '天心区'];
  var STREETS = ['人民路', '解放路', '建设路', '中山路', '和平路', '文化路', '长江路', '黄河路', '友谊路', '光明路',
    '胜利路', '新华路', '青年路', '延安路', '南京路', '北京路', '科技路', '创新大道', '金融街', '学府路'];
  var EMAIL_DOMAINS = ['qq.com', '163.com', '126.com', 'gmail.com', 'outlook.com', 'hotmail.com', 'sina.com',
    'foxmail.com', 'yeah.net', 'aliyun.com'];
  var CN_PHRASES = ['系统自动生成', '人工录入', '批量导入', '接口同步', '定时任务', '手工维护', '历史数据', '测试数据',
    '待确认', '已核对', '仓库盘点', '订单同步', '库存预警', '批次合并', '货位调整', '容器拆分', '质检通过', '复核无误',
    '供应商直发', '门店自提', '冷链运输', '整车配送', '零担运输', '跨境清关', '退货入库', '调拨出库', '冻结待审'];
  var LOREM = ['lorem', 'ipsum', 'dolor', 'sit', 'amet', 'consectetur', 'adipiscing', 'elit', 'sed', 'do',
    'eiusmod', 'tempor', 'incididunt', 'ut', 'labore', 'et', 'dolore', 'magna', 'aliqua', 'enim',
    'minim', 'veniam', 'quis', 'nostrud', 'exercitation', 'ullamco', 'laboris', 'nisi', 'aliquip', 'commodo'];

  var CHARSETS = {
    alnum: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    digits: '0123456789',
    hex: '0123456789abcdef',
    alpha: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ',
    cn: '的一是在不了有和人这中大为上个国我以要他时来用们生到作地于出就分对成会可主发年动同工也能下过子说产种面而方后多定行学法所民得经十三之进着等部度家电力里如水化高自二理起小物现实加量都两体制机当使点从业本去把性好应开它合还因由其些然前外天政四日那社义事平形相全表间样与关各重新线内数正心反你明看原又么利比或但质气第向道命此变条只没结解问意建月公无系军很情者最立代想已通并提直题党程展五果料象员革位入常文总次品式活设及管特件长求老头基资边流路级少图山统接知较将组见计别她手角期根论运农指几九区强放决西被干做必战先回则任取据处队南给色光门即保治北造百规热领七海口东导器压志世金增争济阶油思术极交受联什认六共权收证改清己美再采转更单风切打白教速花带安场身车例真务具万每目至达走积示议声报斗完类离华名确才科张信马节话米整空元况今集温传土许步群广石记需段研界拉林律叫且究观越织装影算低持音众书布复容儿须际商非验连断深难近矿千周委素技备半办青省列习响约支般史感劳便团往酸历市克何除消构府称太准精值号率族维划选标写存候毛亲快效斯院查江型眼王按格养易置派层片始却专状育厂京识适属圆包火住调满县局照参红细引听该铁价严龙飞'
  };

  /* ------------------------------ 规则定义 ------------------------------ */

  var RULES = [
    { key: 'auto', label: '自动推断', group: '通用' },
    { key: 'increment', label: 'ID 自增', group: '标识', params: [
      { key: 'start', label: '起始', type: 'number', def: 1 },
      { key: 'step', label: '步长', type: 'number', def: 1 }
    ] },
    { key: 'snowflake', label: '雪花 ID', group: '标识' },
    { key: 'uuid', label: 'UUID', group: '标识' },
    { key: 'code', label: '编码（前缀 + 序号）', group: '标识', params: [
      { key: 'prefix', label: '前缀', type: 'text', def: '' },
      { key: 'start', label: '起始', type: 'number', def: 1 },
      { key: 'length', label: '序号位数', type: 'number', def: 8 }
    ] },
    { key: 'int', label: '整型', group: '数值', params: [
      { key: 'min', label: '最小', type: 'number', def: 1 },
      { key: 'max', label: '最大', type: 'number', def: 100000 }
    ] },
    { key: 'decimal', label: '小数 / 金额', group: '数值', params: [
      { key: 'min', label: '最小', type: 'number', def: 0 },
      { key: 'max', label: '最大', type: 'number', def: 10000 },
      { key: 'scale', label: '小数位', type: 'number', def: 2 }
    ] },
    { key: 'string', label: '随机字符串', group: '文本', params: [
      { key: 'length', label: '长度', type: 'number', def: 12 },
      { key: 'charset', label: '字符集', type: 'select', def: 'alnum', options: [
        { value: 'alnum', label: '字母 + 数字' },
        { value: 'lower', label: '小写字母' },
        { value: 'upper', label: '大写字母' },
        { value: 'digits', label: '纯数字' },
        { value: 'hex', label: '十六进制' },
        { value: 'cn', label: '中文' }
      ] }
    ] },
    { key: 'text', label: '文本段落', group: '文本', params: [
      { key: 'minLength', label: '最短', type: 'number', def: 10 },
      { key: 'maxLength', label: '最长', type: 'number', def: 60 }
    ] },
    { key: 'cnText', label: '中文短语', group: '文本' },
    { key: 'cnName', label: '姓名（中文）', group: '人员' },
    { key: 'enName', label: '姓名（英文）', group: '人员' },
    { key: 'gender', label: '性别', group: '人员', params: [
      { key: 'values', label: '候选值', type: 'text', def: '男,女' }
    ] },
    { key: 'phone', label: '手机号', group: '联系' },
    { key: 'tel', label: '电话（座机）', group: '联系' },
    { key: 'email', label: '邮箱', group: '联系' },
    { key: 'address', label: '地址', group: '联系' },
    { key: 'idCard', label: '身份证号', group: '联系' },
    { key: 'ip', label: 'IP 地址', group: '网络' },
    { key: 'url', label: 'URL', group: '网络' },
    { key: 'dateTime', label: '时间', group: '时间', params: [
      { key: 'start', label: '开始', type: 'text', def: '2020-01-01 00:00:00' },
      { key: 'end', label: '结束', type: 'text', def: '2025-12-31 23:59:59' }
    ] },
    { key: 'date', label: '日期', group: '时间', params: [
      { key: 'start', label: '开始', type: 'text', def: '2020-01-01' },
      { key: 'end', label: '结束', type: 'text', def: '2025-12-31' }
    ] },
    { key: 'time', label: '时刻', group: '时间' },
    { key: 'enum', label: '枚举（候选值）', group: '通用', params: [
      { key: 'values', label: '候选值（逗号分隔）', type: 'text', def: 'A,B' }
    ] },
    { key: 'boolean', label: '布尔', group: '通用', params: [
      { key: 'trueValue', label: '真值', type: 'text', def: '1' },
      { key: 'falseValue', label: '假值', type: 'text', def: '0' }
    ] },
    { key: 'const', label: '固定值', group: '通用', params: [
      { key: 'value', label: '值', type: 'text', def: '' }
    ] },
    { key: 'null', label: '空值 NULL', group: '通用' },
    { key: 'custom', label: '自定义（正则表达式）', group: '通用', params: [
      { key: 'pattern', label: '表达式', type: 'text', def: '[A-Z]{3}-[0-9]{4}' }
    ] }
  ];

  var RULE_MAP = {};
  RULES.forEach(function (r) { RULE_MAP[r.key] = r; });

  /* ------------------------------ 迷你正则生成器 ------------------------------ */

  var ESCAPE_SETS = {
    d: '0123456789'.split(''),
    w: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_'.split(''),
    s: [' ', '\t'],
    D: 'abcdefghijklmnopqrstuvwxyz'.split(''),
    W: '-'.split(''),
    S: 'abcdefghijklmnopqrstuvwxyz0123456789'.split(''),
    n: ['\n'],
    t: ['\t']
  };

  /** 把一段简单正则表达式编译成「随机取值函数」，支持 | () [] . \d \w 量词 */
  function compilePattern(pattern, rand) {
    var pos = 0;

    function parseSeq() {
      var alternatives = [];
      var seq = [];
      while (pos < pattern.length) {
        var ch = pattern[pos];
        if (ch === ')') break;
        if (ch === '|') {
          pos += 1;
          alternatives.push(seq);
          seq = [];
          continue;
        }
        seq.push(parseAtom());
      }
      alternatives.push(seq);
      return function () {
        var chosen = alternatives[Math.floor(rand() * alternatives.length)];
        var out = '';
        for (var i = 0; i < chosen.length; i += 1) out += chosen[i]();
        return out;
      };
    }

    function parseAtom() {
      var ch = pattern[pos];
      var sampler;
      if (ch === '(') {
        pos += 1;
        if (pattern[pos] === '?') {
          pos += 1;
          if (pattern[pos] === ':') pos += 1;
          else if (pattern[pos] === '<' && pattern[pos + 1] !== '=' && pattern[pos + 1] !== '!') {
            while (pos < pattern.length && pattern[pos] !== '>') pos += 1;
            pos += 1;
          } else {
            // (?=...) (?<=...) 等断言不支持，直接跳过整个分组
            var depth = 1;
            while (pos < pattern.length && depth > 0) {
              if (pattern[pos] === '(') depth += 1;
              else if (pattern[pos] === ')') depth -= 1;
              pos += 1;
            }
            return function () { return ''; };
          }
        }
        sampler = parseSeq();
        if (pattern[pos] === ')') pos += 1;
      } else if (ch === '[') {
        sampler = parseClass();
      } else if (ch === '\\') {
        pos += 1;
        var esc = pattern[pos];
        pos += 1;
        var set = ESCAPE_SETS[esc] || [esc];
        sampler = function () { return pick(rand, set); };
      } else if (ch === '.') {
        pos += 1;
        var dotPool = 'abcdefghijklmnopqrstuvwxyz0123456789'.split('');
        sampler = function () { return pick(rand, dotPool); };
      } else {
        pos += 1;
        sampler = (function (c) { return function () { return c; }; })(ch);
      }

      var min = 1;
      var max = 1;
      var q = pattern[pos];
      if (q === '*') { min = 0; max = 4; pos += 1; }
      else if (q === '+') { min = 1; max = 5; pos += 1; }
      else if (q === '?') { min = 0; max = 1; pos += 1; }
      else if (q === '{') {
        var m = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(pos));
        if (m) {
          pos += m[0].length;
          min = parseInt(m[1], 10);
          max = m[2] === undefined ? min : (m[3] ? parseInt(m[3], 10) : min + 5);
        }
      }
      if (min === 1 && max === 1) return sampler;
      return function () {
        var n = intBetween(rand, min, Math.max(min, max));
        var out = '';
        for (var i = 0; i < n; i += 1) out += sampler();
        return out;
      };
    }

    function parseClass() {
      pos += 1;
      var negate = false;
      if (pattern[pos] === '^') { negate = true; pos += 1; }
      var chars = [];
      while (pos < pattern.length && pattern[pos] !== ']') {
        if (pattern[pos] === '\\') {
          pos += 1;
          var esc = pattern[pos];
          pos += 1;
          if (ESCAPE_SETS[esc]) chars = chars.concat(ESCAPE_SETS[esc]);
          else chars.push(esc);
          continue;
        }
        if (pattern[pos + 1] === '-' && pattern[pos + 2] && pattern[pos + 2] !== ']') {
          var from = pattern.charCodeAt(pos);
          var to = pattern.charCodeAt(pos + 2);
          for (var c = from; c <= to && c - from < 200; c += 1) chars.push(String.fromCharCode(c));
          pos += 3;
          continue;
        }
        chars.push(pattern[pos]);
        pos += 1;
      }
      pos += 1;
      if (negate) {
        var pool = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');
        chars = pool.filter(function (c) { return chars.indexOf(c) < 0; });
      }
      if (!chars.length) chars = ['x'];
      return function () { return pick(rand, chars); };
    }

    return parseSeq();
  }

  /* ------------------------------ 各规则取值 ------------------------------ */

  function parseDate(str, fallback) {
    var t = Date.parse(String(str || '').replace(' ', 'T'));
    return isFinite(t) ? t : fallback;
  }

  function formatDateTime(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2) + ' ' +
      pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) + ':' + pad(d.getSeconds(), 2);
  }

  function formatDate(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2);
  }

  function randomTimeBetween(rand, startStr, endStr, formatter) {
    var start = parseDate(startStr, parseDate('2020-01-01 00:00:00', Date.now()));
    var end = parseDate(endStr, parseDate('2025-12-31 23:59:59', Date.now()));
    if (end < start) { var t = start; start = end; end = t; }
    return formatter(start + Math.floor(rand() * (end - start + 1)));
  }

  function splitValues(text) {
    return String(text == null ? '' : text)
      .split(/[,，;；|\n]+/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length > 0; });
  }

  function idCard(rand) {
    var area = pick(rand, ['110101', '110105', '310115', '440305', '330106', '320102', '510107', '420106', '430104', '610113']);
    var year = intBetween(rand, 1950, 2005);
    var month = intBetween(rand, 1, 12);
    var day = intBetween(rand, 1, 28);
    var seq = pad(intBetween(rand, 1, 999), 3);
    var body = area + year + pad(month, 2) + pad(day, 2) + seq;
    var weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    var codes = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
    var sum = 0;
    for (var i = 0; i < 17; i += 1) sum += parseInt(body.charAt(i), 10) * weights[i];
    return body + codes[sum % 11];
  }

  var GENERATORS = {
    increment: function (p, ctx) {
      return num(p.start, 1) + ctx.rowIndex * num(p.step, 1);
    },
    snowflake: function (p, ctx) {
      var base = ctx.baseTime || Date.now();
      return String(base * 4194304 + ctx.rowIndex * 4 + intBetween(ctx.rand, 0, 3));
    },
    uuid: function (p, ctx) {
      var hex = '0123456789abcdef';
      var out = '';
      for (var i = 0; i < 36; i += 1) {
        if (i === 8 || i === 13 || i === 18 || i === 23) { out += '-'; continue; }
        if (i === 14) { out += '4'; continue; }
        if (i === 19) { out += hex.charAt(intBetween(ctx.rand, 8, 11)); continue; }
        out += hex.charAt(intBetween(ctx.rand, 0, 15));
      }
      return out;
    },
    code: function (p, ctx) {
      var start = num(p.start, 1);
      var len = Math.max(1, num(p.length, 8));
      return String(p.prefix || '') + pad(start + ctx.rowIndex, len);
    },
    int: function (p, ctx) {
      return intBetween(ctx.rand, num(p.min, 1), num(p.max, 100000));
    },
    decimal: function (p, ctx) {
      var min = num(p.min, 0);
      var max = num(p.max, 10000);
      var scale = Math.max(0, num(p.scale, 2));
      var v = min + ctx.rand() * (max - min);
      return Number(v.toFixed(scale));
    },
    string: function (p, ctx) {
      var len = Math.max(1, num(p.length, 12));
      var pool = CHARSETS[p.charset] || CHARSETS.alnum;
      var chars = pool.split('');
      var out = '';
      for (var i = 0; i < len; i += 1) out += pick(ctx.rand, chars);
      return out;
    },
    text: function (p, ctx) {
      var min = Math.max(1, num(p.minLength, 10));
      var max = Math.max(min, num(p.maxLength, 60));
      var target = intBetween(ctx.rand, min, max);
      var out = '';
      var guard = 0;
      while (out.length < target && guard < 200) {
        guard += 1;
        var piece = ctx.rand() < 0.5 ? pick(ctx.rand, CN_PHRASES) : pick(ctx.rand, LOREM);
        out += (out ? ' ' : '') + piece;
      }
      return out.slice(0, max);
    },
    cnText: function (p, ctx) {
      var n = intBetween(ctx.rand, 1, 3);
      var out = '';
      for (var i = 0; i < n; i += 1) out += pick(ctx.rand, CN_PHRASES);
      return out;
    },
    cnName: function (p, ctx) {
      var given = '';
      var n = ctx.rand() < 0.35 ? 1 : 2;
      for (var i = 0; i < n; i += 1) given += pick(ctx.rand, CN_GIVEN);
      return pick(ctx.rand, CN_SURNAMES) + given;
    },
    enName: function (p, ctx) {
      return pick(ctx.rand, EN_FIRST) + ' ' + pick(ctx.rand, EN_LAST);
    },
    gender: function (p, ctx) {
      var values = splitValues(p.values);
      if (!values.length) values = ['男', '女'];
      return pick(ctx.rand, values);
    },
    phone: function (p, ctx) {
      var prefix = pick(ctx.rand, ['130', '131', '132', '133', '134', '135', '136', '137', '138', '139',
        '150', '151', '152', '155', '156', '158', '159', '170', '176', '177', '180', '182', '185', '186', '188', '189', '199']);
      var tail = '';
      for (var i = 0; i < 8; i += 1) tail += intBetween(ctx.rand, 0, 9);
      return prefix + tail;
    },
    tel: function (p, ctx) {
      var area = pick(ctx.rand, ['010', '021', '022', '023', '024', '025', '027', '028', '029', '0571', '0755', '020']);
      var n = area.length === 3 ? 8 : 7;
      var tail = '';
      for (var i = 0; i < n; i += 1) tail += intBetween(ctx.rand, 0, 9);
      return area + '-' + tail;
    },
    email: function (p, ctx) {
      var name = '';
      var pool = 'abcdefghijklmnopqrstuvwxyz'.split('');
      var len = intBetween(ctx.rand, 5, 10);
      for (var i = 0; i < len; i += 1) name += pick(ctx.rand, pool);
      return name + intBetween(ctx.rand, 1, 999) + '@' + pick(ctx.rand, EMAIL_DOMAINS);
    },
    address: function (p, ctx) {
      return pick(ctx.rand, PROVINCES) + pick(ctx.rand, CITIES) + '市' + pick(ctx.rand, DISTRICTS) +
        pick(ctx.rand, STREETS) + intBetween(ctx.rand, 1, 999) + '号';
    },
    idCard: function (p, ctx) {
      return idCard(ctx.rand);
    },
    ip: function (p, ctx) {
      return intBetween(ctx.rand, 1, 223) + '.' + intBetween(ctx.rand, 0, 255) + '.' +
        intBetween(ctx.rand, 0, 255) + '.' + intBetween(ctx.rand, 1, 254);
    },
    url: function (p, ctx) {
      var pool = 'abcdefghijklmnopqrstuvwxyz'.split('');
      var path = '';
      var len = intBetween(ctx.rand, 4, 10);
      for (var i = 0; i < len; i += 1) path += pick(ctx.rand, pool);
      return 'https://' + pick(ctx.rand, ['www', 'api', 'shop', 'blog', 'docs']) + '.example.com/' + path;
    },
    dateTime: function (p, ctx) {
      return randomTimeBetween(ctx.rand, p.start, p.end, formatDateTime);
    },
    date: function (p, ctx) {
      return randomTimeBetween(ctx.rand, p.start, p.end, formatDate);
    },
    time: function (p, ctx) {
      return pad(intBetween(ctx.rand, 0, 23), 2) + ':' + pad(intBetween(ctx.rand, 0, 59), 2) + ':' +
        pad(intBetween(ctx.rand, 0, 59), 2);
    },
    enum: function (p, ctx) {
      var values = splitValues(p.values);
      if (!values.length) return '';
      return pick(ctx.rand, values);
    },
    boolean: function (p, ctx) {
      return ctx.rand() < 0.5 ? String(p.trueValue == null ? '1' : p.trueValue) : String(p.falseValue == null ? '0' : p.falseValue);
    },
    const: function (p) {
      return p.value == null ? '' : String(p.value);
    },
    null: function () {
      return null;
    },
    custom: function (p, ctx) {
      var pattern = String(p.pattern || '');
      if (!pattern) return '';
      if (!ctx._sampler || ctx._samplerPattern !== pattern) {
        ctx._samplerPattern = pattern;
        ctx._sampler = compilePattern(pattern, ctx.rand);
      }
      return ctx._sampler();
    }
  };

  /* ------------------------------ 类型适配 ------------------------------ */

  function intBounds(col) {
    var t = String(col.baseType || '').toLowerCase();
    var unsigned = col.unsigned;
    if (t === 'tinyint') return unsigned ? [0, 255] : [-128, 127];
    if (t === 'smallint' || t === 'int2' || t === 'smallserial' || t === 'serial2') return [-32768, 32767];
    if (t === 'mediumint') return [-8388608, 8388607];
    if (t === 'bit') return [0, 1];
    if (t === 'bigint' || t === 'int8' || t === 'bigserial' || t === 'serial8') return [-9007199254740991, 9007199254740991];
    if (t === 'int' || t === 'integer' || t === 'int4' || t === 'serial' || t === 'serial4') return [-2147483648, 2147483647];
    return [-9007199254740991, 9007199254740991];
  }

  /** 把生成的值裁剪到列类型允许的范围 / 长度内 */
  function fitValue(col, value) {
    if (value === null || value === undefined) return null;
    var kind = col.kind || 'string';
    if (kind === 'int') {
      var n = Number(value);
      // 非数字（枚举里填了字母等）时原样保留，交给格式化器加引号
      if (!isFinite(n)) return String(value);
      n = Math.round(n);
      var b = intBounds(col);
      if (n < b[0]) n = b[0];
      if (n > b[1]) n = b[1];
      return n;
    }
    if (kind === 'decimal') {
      var d = Number(value);
      if (!isFinite(d)) return String(value);
      var scale = col.scale == null ? null : col.scale;
      if (scale !== null && scale >= 0) d = Number(d.toFixed(Math.min(scale, 10)));
      return d;
    }
    var s = String(value);
    if (kind === 'string' && col.length && s.length > col.length) {
      s = s.slice(0, col.length);
    }
    return s;
  }

  /* ------------------------------ 主入口 ------------------------------ */

  function resolveRule(col) {
    if (col.rule && col.rule !== 'auto' && RULE_MAP[col.rule]) {
      return { rule: col.rule, params: col.params || {} };
    }
    var sug = col.suggestion;
    if (sug && RULE_MAP[sug.rule]) return { rule: sug.rule, params: sug.params || {} };
    return { rule: 'string', params: { length: 12, charset: 'alnum' } };
  }

  function generateValue(col, ctx) {
    var resolved = resolveRule(col);
    var gen = GENERATORS[resolved.rule] || GENERATORS.string;
    var raw = gen(resolved.params, ctx);
    return fitValue(col, raw);
  }

  /**
   * 生成数据行
   * @param {Array} columns 列配置
   * @param {number} count 条数
   * @param {Object} options { seed }
   * @returns {{columns: Array, rows: Array<Array>}}
   */
  function generateRows(columns, count, options) {
    var opts = options || {};
    var rand = opts.seed ? createRandom(opts.seed) : Math.random;
    var cols = (columns || []).filter(function (c) { return c.enabled !== false; });
    var rows = [];
    var uniqSets = {};
    var baseTime = Date.now();
    cols.forEach(function (c) {
      if (c.unique) uniqSets[c.id] = {};
    });

    for (var i = 0; i < count; i += 1) {
      var row = [];
      for (var j = 0; j < cols.length; j += 1) {
        var col = cols[j];
        var nullRate = num(col.nullRate, 0);
        var value = null;
        if (col.rule === 'null' || (nullRate > 0 && rand() * 100 < nullRate)) {
          value = null;
        } else {
          var ctx = { rand: rand, rowIndex: i, baseTime: baseTime };
          var attempt = 0;
          value = generateValue(col, ctx);
          if (col.unique) {
            var seen = uniqSets[col.id];
            while (value !== null && seen[String(value)] && attempt < 40) {
              attempt += 1;
              value = generateValue(col, ctx);
            }
            if (value !== null) {
              if (seen[String(value)] && typeof value === 'string') value = value + '-' + i;
              seen[String(value)] = 1;
            }
          }
        }
        row.push(value);
      }
      rows.push(row);
    }
    return { columns: cols, rows: rows };
  }

  return {
    RULES: RULES,
    RULE_MAP: RULE_MAP,
    CHARSETS: CHARSETS,
    createRandom: createRandom,
    compilePattern: compilePattern,
    splitValues: splitValues,
    fitValue: fitValue,
    resolveRule: resolveRule,
    generateValue: generateValue,
    generateRows: generateRows,
    formatDateTime: formatDateTime,
    formatDate: formatDate
  };
});
