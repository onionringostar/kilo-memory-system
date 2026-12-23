// reads "--name value" and the words in between (instead of the optimist package)
module.exports = function (words) {
  var out = { _: [] };
  for (var i = 0; i < words.length; i++) {
    var m = words[i].match(/^--([^=]+)(?:=(.*))?$/);
    if (m) out[m[1]] = m[2] !== undefined ? m[2] : words[++i];
    else out._.push(words[i]);
  }
  return out;
};
