var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function pad(s, n) { s = String(s); while (s.length < n) s = ' ' + s; return s; }
function day(date) { return DAYS[new Date(date + 'T12:00:00Z').getUTCDay()]; }

exports.line = function (e) {
  var short = e.text.length > 40 ? e.text.slice(0, 37) + '...' : e.text;
  return pad(e.number, 3) + '  ' + e.date + '  ' + short;
};

exports.page = function (e) {
  var out = [day(e.date) + ', ' + e.date, ''], row = '';
  e.text.split(' ').forEach(function (word) {
    if ((row + ' ' + word).length > 60) { out.push(row); row = word; }
    else row = row ? row + ' ' + word : word;
  });
  return out.concat(row).join('\n');
};
