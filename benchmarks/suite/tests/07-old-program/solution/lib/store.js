// the diary file: a first line "DIARY1" and then everything, enciphered and in base64
var fs = require('fs'), path = require('path'), sys = require('./sys'), EventEmitter = require('events').EventEmitter;
var lock = require('./lock');

function Store(file, key) {
  EventEmitter.call(this);
  this.file = file;
  this.key = key;
  this.entries = [];
}
sys.inherits(Store, EventEmitter);

Store.prototype.open = function () {
  var self = this;
  fs.access(this.file, function (missing) {
    if (missing) return self.emit('ready', self.entries);
    fs.readFile(self.file, 'ascii', function (err, text) {
      if (err) return self.emit('problem', 'the diary file can not be read');
      var lines = text.split('\n');
      if (lines[0].trim() !== 'DIARY1') return self.emit('problem', 'this is not a diary file');
      try {
        var plain = lock.open(lines.slice(1).join(''), self.key);
        self.entries = plain.split('\x1e').filter(function (p) { return p; }).map(function (p, i) {
          var parts = p.split('\x1f');
          return { number: i + 1, date: parts[0], text: parts[1] };
        });
      } catch (e) {
        return self.emit('problem', 'wrong key word');
      }
      self.emit('ready', self.entries);
    });
  });
};

Store.prototype.add = function (text, date) {
  var entry = { number: this.entries.length + 1, date: date || new Date().toISOString().slice(0, 10), text: text };
  this.entries.push(entry);
  return entry;
};

Store.prototype.save = function (done) {
  var plain = this.entries.map(function (e) { return e.date + '\x1f' + e.text; }).join('\x1e');
  var closed = lock.close(plain, this.key).match(/.{1,64}/g).join('\n');
  fs.writeFile(this.file, 'DIARY1\n' + closed + '\n', done);
};

exports.Store = Store;
