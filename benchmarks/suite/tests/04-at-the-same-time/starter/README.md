# Stock

Keeps the number of things in stock in a JSON file. The web shop (`src/shop.js`) and the till in the store (`src/till.js`) are
two programs that run at the same time and use the same file.

```js
const stock = new Stock("stock.json")
await stock.add("mug", 10)        // 10 more; returns the new number
await stock.reserve("mug", 2)     // true if there were enough (and takes them), false if not
await stock.level("mug")          // how many are left (0 for unknown things)
```
A number that is not a positive whole number throws an error.
