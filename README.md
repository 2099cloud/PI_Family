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

- **觀眾投稿。** `sheets-config.js` 已填入目前的 Apps Script `/exec` 網址。觀眾沿用既有主舞台 QR Code。結果頁會先嘗試開啟相機，如果無法直接開啟，可以在掃描視窗重試，或拍攝／選擇 QR Code 照片。網站會驗證 QR Code 後送出選填姓名、留言、展區參觀順序與純數字 Family 編號。若日後更換部署網址，更新這個檔案即可。
- **Apps Script 部署。** 沿用目前的 `/exec`。Apps Script 專案需要同時包含 `doPost` 與 `doGet`。使用另外提供的 `PiFamily-GoogleSheets-VisitColumns.gs` 取代上一版整合腳本。若原專案分成讀取與寫入兩個檔案，整合後請確認 `doGet` 和 `doPost` 各只定義一次。改動後從「部署 → 管理部署作業 → 編輯」部署原網頁應用程式的新版本。新投稿的展間順序會從「參觀第 1 站」到「參觀第 7 站」由左至右填入同一列。未走訪的欄位留空。舊欄位與舊留言保留。
- **留言牆。** 在投影裝置開啟 `live-wall.html`，輸入目前 Apps Script 裡 `PI_WALL_SIGNING_KEY` 的值，也就是該行引號之間的文字。網頁會在當前頁面記憶體使用金鑰產生短效簽章，重新整理後需要再輸入。GitHub Pages 本身不要求 ChatGPT 登入。
- 讀取金鑰、Apps Script 原始檔和印有主舞台 QR Code 的 PDF 都請另外保管。它們不需要放進 GitHub 儲存庫。
- 集點與留言草稿記錄在瀏覽器，切換到 GitHub Pages 網址時會形成一份新的紀錄。

## 編輯 Family 抽選與角色圖片

七張正式辨識圖放在 `targets/`，位置與命名如下。替換圖片時使用同名的 WebP 檔即可，展區對應由 `targets.json` 管理。當外部辨識圖無法讀取時，集點頁會改用頁面內建的原版辨識圖。首頁鴨嘴獸圖與三個集點頁面的粉圓體、Fredoka 也已內建到頁面。

| 辨識圖路徑 | 展區 |
|---|---|
| `targets/pi-stop-1.webp` | 聽～共鳴 |
| `targets/pi-stop-2.webp` | 訊號差 |
| `targets/pi-stop-3.webp` | 觀景窗 |
| `targets/pi-stop-4.webp` | 低頻率 |
| `targets/pi-stop-5.webp` | 小語奏 |
| `targets/pi-stop-6.webp` | 潮 |
| `targets/pi-stop-7.webp` | 小人類使用說明 |

編輯 `families.json` 的 `byVisitCount`。左側的 `"3"` 代表參觀三個展間，右側列出該組可以抽到的數字編號。舉例來說，可將原本的第三組那行改為：

```json
"3": [4, 8, 23]
```

這樣參觀三站的使用者會等機率抽到 4、8 或 23 號。請保留 1～7 個展間各自對應的清單，並在每組放入至少一個正整數。同一隻可放進多組。重新整理時會沿用同一份足跡已抽到且仍在清單內的角色，已投稿或正在重試的角色也會保留原編號。

圖片放在 `media/families/`，檔名直接使用編號，例如 `23.webp`。預設是 WebP，也可將 `imageExtension` 改成 `png`、`jpg` 或 `jpeg`，並讓所有圖片用對應副檔名。檔名和副檔名請用小寫。圖片未上傳時，結果頁會顯示抽到的編號與待補圖提示。

## 留言牆字體與表情

保留 `fonts/` 和 `media/reactions/` 內的檔案。留言牆的粉圓體、辰宇落雁體與悠哉字體已直接嵌入 `live-wall.html`，並保留 TrueType 備援。右側表情以本站的 PNG 顯示。

表情圖像使用 [Twemoji](https://github.com/jdecked/twemoji)，由 Twitter, Inc. 與貢獻者製作，採 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。授權全文位於 `media/reactions/LICENSE-GRAPHICS`。

留言牆每 30 秒從底部滑入一次主舞台 QR Code 提示，滑入動畫為 2.1 秒，從開始滑入算起 10 秒後返回留言牆。主畫面標題右側也會顯示同一張 QR Code。QR Code 已嵌入 `live-wall.html`，能開啟留言牆的人也能看見並掃描。
