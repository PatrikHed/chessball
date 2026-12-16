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
