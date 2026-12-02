import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { installApiRewrite } from "./lib/api-base";
import "./styles/index.css";

// S6：手机端可配置 PC 后端地址（仅重写相对 /api/ 请求；PC 同源不受影响）
installApiRewrite();

// S6.5：Android 返回键改由 <NativeBackHandler/> 处理（一级页退出/子页返回，不依赖 history.length）

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
