import { settings } from "./settings.js"
import { shippingFor } from "./shipping.js"
const s = settings(process.argv[2])
for (const total of [20, 45, 70, 90]) for (const member of [false, true]) console.log(total, member ? "member" : "guest ", shippingFor({ total, member }, s))
