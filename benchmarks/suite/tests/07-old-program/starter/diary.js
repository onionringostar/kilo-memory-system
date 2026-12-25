#!/usr/bin/env node
// diary 0.3.1 - (c) 2011
var sys = require('sys'),
    path = require('path'),
    argv = require('optimist').argv,
    Store = require('./lib/store').Store,
    layout = require('./lib/layout');

require.paths.unshift(path.join(__dirname, 'lib'));

var file = argv.file || path.join(__dirname, 'diary.dat');
var command = argv._[0], rest = argv._.slice(1);

function usage() {
  sys.puts('usage: node diary.js list|read|write|find|stats --key WORD');
  process.exit(1);
}
if (!command || !argv.key) usage();

var store = new Store(file, String(argv.key));

store.on('ready', function (entries) {
  switch (command) {
    case 'list':
      entries.slice().reverse().forEach(function (e) { sys.puts(layout.line(e)); });
      break;
    case 'read':
      var entry = entries[Number(rest[0]) - 1];
      if (!entry) { sys.puts('There is no entry ' + rest[0]); process.exit(1); }
      sys.puts(layout.page(entry));
      break;
    case 'write':
      var made = store.add(rest.join(' '), argv.date);
      store.save(function () { sys.puts('Written: entry ' + made.number); });
      break;
    case 'find':
      var hits = entries.filter(function (e) { return e.text.toLowerCase().indexOf(rest.join(' ').toLowerCase()) >= 0; });
      hits.forEach(function (e) { sys.puts(layout.line(e)); });
      sys.puts(hits.length + ' found');
      break;
    case 'stats':
      var words = 0;
      entries.forEach(function (e) { words += e.text.split(/\s+/).length; });
      sys.puts(entries.length + ' entries, ' + words + ' words');
      break;
    default:
      usage();
  }
});
store.on('problem', function (message) {
  sys.print('Sorry: ' + message + '\n');
  process.exit(2);
});
store.open();
