// makes the diary unreadable for others
var crypto = require('crypto');
var MARK = 'ok:';

// crypto.createCipher is gone from node; this makes the key and the start value from the word in the same way
function keys(word) {
  var all = Buffer.alloc(0), last = Buffer.alloc(0), w = Buffer.from(word, 'latin1');
  while (all.length < 40) { last = crypto.createHash('md5').update(Buffer.concat([last, w])).digest(); all = Buffer.concat([all, last]); }
  return [all.slice(0, 24), all.slice(24, 40)];
}

exports.close = function (plain, key) {
  var k = keys(key), c = crypto.createCipheriv('aes-192-cbc', k[0], k[1]);
  return Buffer.concat([c.update(MARK + plain, 'utf8'), c.final()]).toString('base64');
};

exports.open = function (closed, key) {
  var k = keys(key), d = crypto.createDecipheriv('aes-192-cbc', k[0], k[1]);
  var plain = Buffer.concat([d.update(Buffer.from(closed, 'base64')), d.final()]).toString('utf8');
  if (plain.indexOf(MARK) !== 0) throw new Error('wrong key');
  return plain.slice(MARK.length);
};
