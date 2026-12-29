// MODE로 같은 앱을 네 가지 설정으로 빌드한다. compare.ts가 부른다.
import path from "node:path";

const webpackOnly = {
  webpack(config, { webpack }) {
    config.resolve.alias.greeting = path.join(import.meta.dirname, "src/greet.js");
    config.resolve.alias["@content"] = path.join(import.meta.dirname, "src/content");
    config.module.rules.push({ test: /\.txt$/, type: "asset/source" });
    config.plugins.push(new webpack.DefinePlugin({ __APP_VERSION__: JSON.stringify("1.4.0") }));
    return config;
  },
};

const turbopack = {
  root: import.meta.dirname,
  // 폴더 별칭은 "/*"까지 써야 한다. "@content"만 쓰면 정확히 그 이름만 맞는다.
  resolveAlias: { greeting: "./src/greet.js", "@content/*": "./src/content/*" },
  rules: { "*.txt": { type: "text" } }, // 16.4 이상
};

export default {
  webpack: webpackOnly,
  // 흔한 실수: DefinePlugin에 쓰던 JSON.stringify를 그대로 옮긴다
  mistake: { turbopack, compiler: { define: { __APP_VERSION__: JSON.stringify("1.4.0") } } },
  turbopack: { turbopack, compiler: { define: { __APP_VERSION__: "1.4.0" } } },
}[process.env.MODE ?? "turbopack"];
