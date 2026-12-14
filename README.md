# 共振效應｜PI Family GitHub Pages 版

這個套件包含影像辨識集點站及「人科共鳴曲!」留言牆。網站是靜態檔案，可部署在 GitHub Pages。留言的寫入與讀取沿用現有 Google Apps Script 網頁應用程式。

## 部署到 GitHub Pages

1. 解壓縮 ZIP。把解壓後的內容（含隱藏檔）放到 GitHub 儲存庫的 `main` 分支根目錄，包含 `index.html`、`.nojekyll` 和所有資產資料夾。
2. 打開儲存庫的 **Settings → Pages**。在 **Build and deployment** 選 **Deploy from a branch**，再選 `main` 和 `/(root)`，然後儲存。
3. 從 Pages 提供的 HTTPS 網址開啟網站。專案儲存庫的網址通常是 `https://帳號.github.io/儲存庫名/`。

[GitHub 官方的 Pages 發布來源說明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

| 路徑 | 功能 |
|---|---|
| `index.html` | 展覽首頁 |
| `journey.html` | 相機辨識、七站集點 |
| `family.html` | 足跡結果、留言與主舞台 QR Code |
| `live-wall.html` | 「人科共鳴曲!」留言牆、悠哉字體、表情動畫 |

兩站可使用同一個儲存庫。部署完成後，集點網站入口是 Pages 網址本身，留言牆入口是 Pages 網址加上 `live-wall.html`。網站使用相對路徑，可部署於專案儲存庫的子路徑。相機請從 HTTPS 網址開啟並允許使用權限。

## Google Sheets

- **觀眾投稿。** `sheets-config.js` 已填入目前的 Apps Script `/exec` 網址。觀眾沿用既有主舞台 QR Code，網站會驗證後送出選填姓名、留言、展區參觀順序與純數字 Family 編號。若日後更換部署網址，更新這個檔案即可。
- **Apps Script 部署。** 沿用目前的 `/exec`。Apps Script 專案需要同時包含 `doPost` 與 `doGet`。可使用先前另附的 `PiFamily-GoogleSheets-Complete.gs`，或保留同一專案中的讀取與寫入檔，各只定義一次。改動後從「部署 → 管理部署作業 → 編輯」部署原網頁應用程式的新版本。
- **留言牆。** 在投影裝置開啟 `live-wall.html`，輸入目前 Apps Script 裡 `PI_WALL_SIGNING_KEY` 的值，也就是該行引號之間的文字。網頁會在當前頁面記憶體使用金鑰產生短效簽章，重新整理後需要再輸入。GitHub Pages 本身不要求 ChatGPT 登入。
- 讀取金鑰、Apps Script 原始檔和印有主舞台 QR Code 的 PDF 都請另外保管。它們不需要放進 GitHub 儲存庫。
- 集點與留言草稿記錄在瀏覽器，切換到 GitHub Pages 網址時會形成一份新的紀錄。

## 辨識圖、Family 區間和角色圖片

- 七張正式辨識圖在 `targets/`，各站的對應檔案在 `targets.json`。
- `families.json` 中的 `ranges` 以完成的展區數為鍵，每個值是包含兩端的 Family 編號區間。暫定 1～7 站依序是 1–5、1–5、4–8、6–10、8–12、12–16、15–20。
- 同一組已確認的足跡使用保存在此瀏覽器的 Family 編號。新增足跡後會依新完成站數的區間分配。
- 有正式 Family 圖片後，把圖放到 `media/`，再把 `families.json` 裡的 `images` 設為例如 `{"3": "./media/family-03.webp"}`。未指定圖片的編號會顯示待補圖。
