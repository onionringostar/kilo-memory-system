// what the old "sys" module of node had
exports.puts = function (s) { process.stdout.write(s + '\n'); };
exports.print = function (s) { process.stdout.write(String(s)); };
exports.inherits = require('util').inherits;
