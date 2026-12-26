import { mount } from "svelte";
import App from "./App.svelte";
import { applyTheme, look } from "./ui.svelte";
import "./style.css";

applyTheme();
look();
mount(App, { target: document.getElementById("app")! });
