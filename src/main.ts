import "@fontsource/barlow/400.css"
import "@fontsource/barlow/500.css"
import "@fontsource/barlow/600.css"
import "@fontsource/barlow-condensed/600.css"
import "@fontsource/barlow-condensed/700.css"
import { BrowserHost } from "@effect/ui/html"
import { Effect, Layer } from "effect"
import { App } from "./App.ts"
import "./styles.css"

const Main = BrowserHost.mount(App, {}, document.getElementById("app")!)

Layer.launch(Main).pipe(Effect.runFork)

let screen = ""
const root = document.getElementById("app")!
const syncScreen = () => {
  const next = root.querySelector(".app")?.getAttribute("data-screen") ?? ""
  if (next !== "" && next !== screen) {
    screen = next
    window.scrollTo(0, 0)
  }
}
new MutationObserver(syncScreen).observe(root, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ["data-screen"]
})
syncScreen()
