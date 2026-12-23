// makes the diary unreadable for others
var crypto = require('crypto');
var MARK = 'ok:';

exports.close = function (plain, key) {
  var c = crypto.createCipher('aes-192-cbc', key);
  return new Buffer(c.update(MARK + plain, 'utf8', 'binary') + c.final('binary'), 'binary').toString('base64');
};

exports.open = function (closed, key) {
  var d = crypto.createDecipher('aes-192-cbc', key);
  var plain = d.update(new Buffer(closed, 'base64').toString('binary'), 'binary', 'utf8') + d.final('utf8');
  if (plain.indexOf(MARK) !== 0) throw new Error('wrong key');
  return plain.slice(MARK.length);
};
