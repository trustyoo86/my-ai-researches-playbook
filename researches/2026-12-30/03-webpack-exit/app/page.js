import greet from "greeting";
import about from "@content/about.txt";

export default function Page() {
  return <pre id="out">{JSON.stringify({ alias: greet(), text: about, version: __APP_VERSION__ })}</pre>;
}
