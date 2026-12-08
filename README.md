# 防汛装备检查记录助手

检查员在现场记录防汛装备存储状态、缺损情况与调用记录，支持离线数据恢复。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 装备仓库 | `warehouse` | 仓库 | 仓库名称、所在地址、负责人 |
| 沙袋登记 | `sandbag` | 沙袋 | 仓库编号、规格、总数 |
| 水泵管理 | `pump` | 水泵 | 设备编号、型号、功率 |
| 救生衣管理 | `lifejacket` | 救生衣 | 仓库编号、规格型号、现有数量 |
| 发电机组 | `generator` | 发电机组 | 设备编号、功率、存放位置 |
| 照明设备 | `light` | 照明设备 | 设备编号、类型、存放位置 |
| 帐篷物资 | `tent` | 帐篷 | 仓库编号、帐篷类型、现有数量 |
| 检查点位 | `point` | 检查点 | 点位编号、点位名称、所属河段 |
| 巡检记录 | `patrol` | 巡检日志 | 点位编号、检查日期、检查员 |
| 缺损登记 | `damage` | 缺损记录 | 装备类型、缺损数量、缺损原因 |
| 装备调用 | `apply` | 调用申请 | 调用装备、调用数量、调用目的 |
| 归还登记 | `giveback` | 归还记录 | 调用编号、归还数量、损耗数量 |
| 气象预警 | `warn` | 预警信息 | 预警类型、预警等级、发布时间 |
| 演练记录 | `drill` | 演练记录 | 演练日期、演练地点、参与人员 |
| 应急通讯 | `contact` | 通讯录 | 姓名、单位、职务 |
| 车辆管理 | `vehicle` | 应急车辆 | 车牌号、车辆类型、载重 |
| 转运船清点 | `transfer` | 转运船 | 批次号、船号、实际穿着、箱内数量、活动箱 |
| 医疗装备 | `medicine` | 医疗装备 | 装备名称、规格、现有数量 |
| 值班安排 | `duty` | 值班表 | 值班日期、班次、值班人员 |
| 离线草稿 | `draft` | 草稿记录 | 点位编号、创建时间、数据内容 |
| 导出报告 | `export` | 巡检报告 | 报告名称、报告周期、生成日期 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `flood-control-patrol:entries` 这一项，或调用 `resetModule(模块)`。

## 工作台使用

移动入口 /desk/index.html。使用 HTTPS 或 localhost 首次在线打开。草稿存于 localStorage，确认的日志存于 IndexedDB。支持定位、离线重开及 JSON 导出，数据按设备及站点保留。

## 转运船救生衣复点

车辆管理工作台的「转运船救生衣复点」（`/transfer`，或 `/vehicle` 页头入口）提供按数艘转运船整组提交的入口：

- **整组复点**：一次提交整组实际穿着与箱内数量，但每艘船、每只活动箱单独复核。船是否就绪只由本船数据
  （船号、清点人、实际穿着、箱内数量、活动箱逐只已复核且合计一致、本船已逐船确认）判定；
  批次合计仅供展示，不能替任何一艘船确认。整组提交会点名列出每一艘未就绪的船。
- **归还办理**：来源船归还、接班船船边清点其中一部分时，可选「仓管接收后补发」或「船边交接、其余入仓」。
  两条路径用同一组幂等事件记录净流向，仓内待发实数与接班船可带走件数一致；页面会即时比对两条路径的账目。
- **船边签名与烘干件**：签名以最新一条为准，同船同数重送只记一次。取走烘干必须登记保管人；
  「下一艘船可发」等于仓内待发实数，「找回责任人」列出仍在外烘干件的保管人。
- **两台手机恢复**：每台手机可导出本机事件 JSON 并粘贴合并；按幂等键去重，先恢复哪台结果都一样。

事件账本与「仓内起始实数」存在 `flood-control-patrol:transfer-events` /
`flood-control-patrol:transfer-baseline`，与模块记录分开保存。业务规则在
`frontend/src/domain/transfer.ts`，页面与落盘适配在 `frontend/src/api/transfer-service.ts`。
