---
description: UI visual consistency and scope restraint guardrails for Fengsheng-Zailin.
---

# UI 開發與視覺一致性規範

在本專案新增或修改任何介面時，必須嚴格遵守以下原則：

1. **先盤點原生風格再動手**：新增任何彈窗、面板、按鈕、滑桿或圖表前，先參考 [tokens.css](css/tokens.css)、[menu-theme.css](css/menu-theme.css)、[table-theme.css](css/table-theme.css) 與 [dialog-theme.css](css/dialog-theme.css)，延續民國諜報 Art Deco 視覺語彙（襯線字體、銳利邊角 `2px–3px`、雙線銅金邊框、深松綠漆面、仿古舊紙、銅版地圖、復古旋鈕滑桿）並直接複用既有資產與徽章；嚴禁套用不搭調的通用現代圓角卡片風格。
2. **禁止亂加系統 Emoji，優先自繪風格一致 SVG**：凡本體未使用系統 Emoji 的按鈕、分頁、標題與徽章，一律不得加入卡通 Emoji；需要圖示時應手繪筆觸與配色統一的輕量 inline SVG，或直接沿用本體圖檔。
3. **嚴格克制，不要亂加未要求項目**：絕不自行新增使用者未要求的 UI 開關、額外設定鈕、裝飾雜訊，或將內部效能分析／測試頁面部署至正式環境。
4. **視覺實測驗證**：調整或新增 UI 後，必須在目標解析度（含平板橫屏）擷取實際渲染畫面目視確認風格一致、無換行破版與元件遮擋後才交付。
