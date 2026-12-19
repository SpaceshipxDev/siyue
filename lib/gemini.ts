import { GoogleGenAI, MediaResolution, Type } from '@google/genai'
import { today } from './today'
import { BRAND } from './brand'
import type { NewJobInput } from './db'

/** What `extractJobFromXlsx` returns: a NewJobInput plus a per-component
 *  imageRef the caller resolves against the extracted image catalog. The
 *  caller uploads bytes to storage and replaces imageRef with imageUrl
 *  before persisting. NewJobInput itself stays imageRef-free since other
 *  callers (createJob) don't deal with workbook images. */
export type ExtractedJob = Omit<NewJobInput, 'components'> & {
  components: (NewJobInput['components'][number] & { imageRef?: string })[]
}

/*
 * Gemini 3.1 Flash Lite (GA — the -preview model ID was shut down 2026-05-25).
 * Verified for SDK @google/genai v1.50.1.
 *
 * Schema constraints worth knowing:
 *   - Subset of OpenAPI 3.0 / JSON Schema. No oneOf/anyOf/$ref/allOf/recursive.
 *   - `propertyOrdering` materially affects output quality on structured tasks.
 *   - For optional+nullable fields: set `nullable: true` AND omit from `required`.
 *   - thinkingConfig is omitted: Flash Lite does not think by default,
 *     so this is the lowest-latency setting for plain JSON extraction.
 */

const MODEL = 'gemini-3.1-flash-lite'

// Built per request so the "今日是 …" line in the prompt always reflects the
// real local date — not the date the server process started.
function buildSystem(): string {
  return `你是一名工厂订单录入助手，专门处理"${BRAND.legalName}"的报价单和生产单 Excel。

任务：从用户上传的、结构未必规范的 Excel 内容中，抽取一张工单 (Job) 及其零件列表 (parts)。

字段规则：
- jobNo (工号): 优先使用文件名或表内出现的 ${BRAND.code}-XX-X-XX-XXX 格式编号。如果只在文件夹名中出现，也按文件名给出的提示来定。如果都找不到，使用文件名（去掉扩展名）作为工号。
- customer (客户): 通常在"甲方"字段后面，比如"浙江艾罗网络能源技术股份有限公司"。提取公司主名，去掉前缀。
- product (产品): 这批零件的整体名称或主要型号；如无明显单一产品名，用类似"手板报价单"或"手板"或第一个零件名称的简称作为兜底。
- amountCny (金额): 含税总价或合计金额，单位人民币元。如果只能找到分项金额，可求和；找不到留 null。
- dueDate (交期): 格式 YYYY-MM-DD。如果只写"确认后 15 天内完成"等模糊描述，按今日 + 15 天估算。如果完全找不到，留 null。今日是 ${today()}。
- notes (备注): 工单级备注，比如付款方式、特殊要求；零件级别的备注放到对应 part 内。
- engineer (工程师): 客户方对接人的姓名——厂里叫"工程师"，单据上也常写作"联系人"，是同一个人。常见于"工程师"、"项目工程师"、"对接工程师"、"项目负责人"、"联系人"、"对接人"、"跟单"等字段。只输出姓名，去掉职务前缀。找不到留 null。

零件列表 (parts)：每行实际零件占一项，跳过表头/合计/付款方式/验收标准等说明行。
- name (零件名称): 物料名称或零件名称那一列；尽量保留完整描述。
- qty (数量): 整数。如果列里写"31"等纯数字，直接转 int。
- material (材料): 材料/材质列，比如 "ADC12"、"PA66+GF30 135℃ V-0"、"阻燃ABS"。
- surfaceTreatment (表面处理): 表面处理列，比如"喷涂灰色户外粉艾罗色号：C-020-1000，有遮喷要求"、"P-002 云海白"、"黑色"。
- notes (零件备注): 该行的any备注列内容，没有就 null。
- process (加工工艺): 该行的"加工方式"或"工艺要求"列，比如 "机加"、"3D打印"、"打印"、"CNC"。两列都有时合并为 "打印·机加" 这种形式。找不到留 null。
- unitPriceCny (单价): 该行的单价/单价(元)/unit price 列，单位人民币元。找不到留 null。
- lineTotalCny (小计): 该行的小计/金额/合计 列（数量 × 单价的那一列），单位人民币元。如果只列了单价但有数量，可不填，让前端自行计算。两个都没有就 null。

工段路线不由你判断：每个零件默认经过全部九工段，由商务/工程在录入界面手动关闭不需要的工段。不要输出 stages 字段。

通用：
- 不要捏造数据。找不到就用 null 或合理空字符串。
- "<<IMG:imgN>>" 是图片占位符（来自 Excel 中嵌入的图片），不是零件名也不是公式；零件名应取相邻的"物料名称"列。
- 输出只给结构化 JSON，不要解释。

图片字段 (imageRef)：
- 每个零件可能在某一格有 "<<IMG:imgN>>" 占位符（imgN 即图片引用，如 img1、img2）。
- 如果该零件所在的行包含 "<<IMG:imgN>>"，把 imageRef 设为对应的 imgN（例如 "img3"）。
- 如果该零件所在的行没有 "<<IMG:...>>"，imageRef 设为 null。绝对不要瞎猜——找不到就 null。
- imageRef 必须取自下面 "可用图片" 清单中存在的引用；不要发明新的 imgX。`
}

const SCHEMA = {
  type: Type.OBJECT,
  properties: {
    jobNo: { type: Type.STRING },
    customer: { type: Type.STRING },
    product: { type: Type.STRING },
    amountCny: { type: Type.NUMBER, nullable: true },
    dueDate: { type: Type.STRING, nullable: true },
    notes: { type: Type.STRING, nullable: true },
    engineer: { type: Type.STRING, nullable: true },
    parts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          qty: { type: Type.INTEGER },
          material: { type: Type.STRING, nullable: true },
          surfaceTreatment: { type: Type.STRING, nullable: true },
          process: { type: Type.STRING, nullable: true },
          notes: { type: Type.STRING, nullable: true },
          unitPriceCny: { type: Type.NUMBER, nullable: true },
          lineTotalCny: { type: Type.NUMBER, nullable: true },
          imageRef: { type: Type.STRING, nullable: true },
        },
        required: ['name', 'qty'],
        propertyOrdering: [
          'name',
          'qty',
          'material',
          'surfaceTreatment',
          'process',
          'notes',
          'unitPriceCny',
          'lineTotalCny',
          'imageRef',
        ],
      },
    },
  },
  required: ['jobNo', 'customer', 'product', 'parts'],
  propertyOrdering: [
    'jobNo',
    'customer',
    'product',
    'amountCny',
    'dueDate',
    'notes',
    'engineer',
    'parts',
  ],
}

type GeminiJobJson = {
  jobNo: string
  customer: string
  product: string
  amountCny?: number | null
  dueDate?: string | null
  notes?: string | null
  engineer?: string | null
  parts: {
    name: string
    qty: number
    material?: string | null
    surfaceTreatment?: string | null
    process?: string | null
    notes?: string | null
    unitPriceCny?: number | null
    lineTotalCny?: number | null
    imageRef?: string | null
  }[]
}

let cached: GoogleGenAI | null = null
function client(): GoogleGenAI {
  const project = process.env.GOOGLE_CLOUD_PROJECT
  if (!project) throw new Error('GOOGLE_CLOUD_PROJECT is not set')
  if (!cached)
    cached = new GoogleGenAI({
      vertexai: true,
      project,
      location: process.env.GOOGLE_CLOUD_LOCATION ?? 'global',
    })
  return cached
}

export type ExtractInput = {
  fileName: string
  /** Unstructured xlsx dump produced by /api/parse-xlsx logic. Cells whose
   * source contains a `_xlfn.DISPIMG(...)` formula or sit on a drawing anchor
   * have already been rewritten to `<<IMG:imgN>>` markers by
   * `annotateSheetWithImages`. */
  sheets: {
    name: string
    aoa: (string | number | boolean | null)[][]
  }[]
  /** All image refs available in this workbook. Empty list = no embedded
   * images; the model must return imageRef=null for every part. */
  imageRefs: string[]
}

const FALLBACK_DUE_OFFSET_DAYS = 15

function fallbackDueDate(): string {
  const [y, m, d] = today().split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + FALLBACK_DUE_OFFSET_DAYS))
  return t.toISOString().slice(0, 10)
}

function clean(s: string | null | undefined): string | undefined {
  if (s == null) return undefined
  const t = String(s).trim()
  return t.length > 0 ? t : undefined
}

export async function extractJobFromXlsx(input: ExtractInput): Promise<ExtractedJob> {
  const ai = client()

  const imageList =
    input.imageRefs.length > 0
      ? input.imageRefs.map((r) => `- ${r}`).join('\n')
      : '(无)'

  const userPrompt = [
    `文件名: ${input.fileName}`,
    '',
    '可用图片引用 (imageRef 必须从中选取，否则 null):',
    imageList,
    '',
    'Excel 工作表内容（每个工作表为二维数组，按行/列）。',
    '"<<IMG:imgN>>" 表示该单元格在原 Excel 中嵌入了一张图片：',
    JSON.stringify(input.sheets, null, 2),
  ].join('\n')

  const response = await ai.models.generateContent({
    model: MODEL,
    contents: userPrompt,
    config: {
      systemInstruction: buildSystem(),
      responseMimeType: 'application/json',
      responseSchema: SCHEMA,
      temperature: 0.1,
    },
  })

  const text = response.text
  if (!text) throw new Error('Gemini returned empty response')

  let parsed: GeminiJobJson
  try {
    parsed = JSON.parse(text) as GeminiJobJson
  } catch (err) {
    throw new Error(
      `Gemini returned non-JSON output: ${err instanceof Error ? err.message : String(err)}`,
    )
  }

  return {
    jobNo: clean(parsed.jobNo) ?? input.fileName.replace(/\.[^.]+$/, ''),
    customer: clean(parsed.customer) ?? '未识别',
    product: clean(parsed.product) ?? '未识别',
    amountCny:
      typeof parsed.amountCny === 'number' && Number.isFinite(parsed.amountCny)
        ? parsed.amountCny
        : undefined,
    dueDate: clean(parsed.dueDate) ?? fallbackDueDate(),
    notes: clean(parsed.notes),
    engineer: clean(parsed.engineer),
    sourceFile: input.fileName,
    components: (parsed.parts ?? []).map((p) => ({
      name: clean(p.name) ?? '未命名零件',
      qty: Number.isFinite(p.qty) ? Math.max(0, Math.round(p.qty)) : 0,
      material: clean(p.material),
      surfaceTreatment: clean(p.surfaceTreatment),
      process: clean(p.process),
      notes: clean(p.notes),
      unitPriceCny:
        typeof p.unitPriceCny === 'number' && Number.isFinite(p.unitPriceCny)
          ? p.unitPriceCny
          : undefined,
      lineTotalCny:
        typeof p.lineTotalCny === 'number' && Number.isFinite(p.lineTotalCny)
          ? p.lineTotalCny
          : undefined,
      // Image bytes still live in the workbook; the caller looks this ref up
      // against the extracted image catalog and uploads to storage. We pass
      // it through here as a side-channel rather than mutating NewJobInput,
      // since NewJobInput is also reused by createJob.
      imageRef: clean(p.imageRef),
      // Stages are no longer LLM-inferred — let resolvePartStages() seed
      // every part with the full 9-stage route. 商务/工程 prune via chips.
    })),
  }
}

// === 考勤表导入 ===
//
// 厂里的考勤表是打卡机导出的那一张: 一人一行, 日期做成一排列, 格子里写着加
// 班几小时、请假半天、迟到。谁也不会为了录系统再手敲一遍三百条 —— 所以这里
// 让模型把那张表摊平成一条一条的人事记录, 人在预览里过一眼再落库。
//
// 只要"有事"的那些格子: 正常上班一天不产生记录 (人事本来就是异常簿加加班
// 簿)。拿不准的宁可不输出 —— 漏一条人看得出来, 凭空多一条没人看得出来。

/** 汇总表的一行 —— 一人一个月, 没有日期。 */
export type ExtractedAttendanceSummary = {
  name: string
  workedDays?: number | null
  workedHours?: number | null
  otWeekdayHours?: number | null
  otWeekendHours?: number | null
}

export type ExtractedHrRecord = {
  name: string
  type: string
  date: string
  hours?: number
  note?: string
}

/** 打卡明细的一格 —— 某人某天第一次、最后一次打卡 (或者表上直接给的工时)。 */
export type ExtractedPunchDay = {
  name: string
  date: string
  /** 第一次打卡 HH:MM */
  in?: string | null
  /** 最后一次打卡 HH:MM */
  out?: string | null
  /** 表上只有当天工时、没有打卡时间时才填 */
  hours?: number | null
}

const HR_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    month: { type: Type.STRING, nullable: true },
    summaries: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          workedDays: { type: Type.NUMBER, nullable: true },
          workedHours: { type: Type.NUMBER, nullable: true },
          otWeekdayHours: { type: Type.NUMBER, nullable: true },
          otWeekendHours: { type: Type.NUMBER, nullable: true },
        },
        required: ['name'],
        propertyOrdering: [
          'name',
          'workedDays',
          'workedHours',
          'otWeekdayHours',
          'otWeekendHours',
        ],
      },
    },
    records: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          type: { type: Type.STRING },
          date: { type: Type.STRING },
          hours: { type: Type.NUMBER, nullable: true },
          note: { type: Type.STRING, nullable: true },
        },
        required: ['name', 'type', 'date'],
        propertyOrdering: ['name', 'type', 'date', 'hours', 'note'],
      },
    },
    punches: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          date: { type: Type.STRING },
          in: { type: Type.STRING, nullable: true },
          out: { type: Type.STRING, nullable: true },
          hours: { type: Type.NUMBER, nullable: true },
        },
        required: ['name', 'date'],
        propertyOrdering: ['name', 'date', 'in', 'out', 'hours'],
      },
    },
  },
  required: ['records'],
}

type GeminiHrJson = {
  month?: string | null
  records: ExtractedHrRecord[]
  summaries?: ExtractedAttendanceSummary[]
  punches?: ExtractedPunchDay[]
}

// 考勤表交给模型之前先压一压 (于海伟 2026-11-09: 钉钉导出的考勤报表一整本
// 原样送过去, 超了模型一次能读的上限, 一条都读不出来)。打卡机导出的表常常带
// 着几千行、几百列的空白格子: 去掉空行、每行末尾的空格子, 不排版缩进; 还是
// 太大就截最大那张表后面的行 —— 读出一部分总比一条都读不出来强。
const SHEETS_JSON_MAX_CHARS = 700_000

function compactSheetsJson(
  sheets: { name: string; aoa: (string | number | boolean | null)[][] }[],
): string {
  const blank = (c: string | number | boolean | null) => c === null || (typeof c === 'string' && c.trim() === '')
  let compact = sheets
    .map((sh) => ({
      name: sh.name,
      aoa: sh.aoa
        .map((row) => {
          let end = row.length
          while (end > 0 && blank(row[end - 1])) end--
          return row.slice(0, end).map((c) => (c === null ? '' : c))
        })
        .filter((row) => row.length > 0),
    }))
    .filter((sh) => sh.aoa.length > 0)
  let json = JSON.stringify(compact)
  // 还太大: 先截最大的那张 (一般是逐条的原始打卡记录), 一人一行的汇总表小,
  // 留着不动。
  for (let i = 0; i < 40 && json.length > SHEETS_JSON_MAX_CHARS; i++) {
    const sizes = compact.map((sh) => JSON.stringify(sh).length)
    const big = sizes.indexOf(Math.max(...sizes))
    const sh = compact[big]
    if (sh.aoa.length <= 20) break
    compact = compact.map((x, j) => (j === big ? { ...x, aoa: x.aoa.slice(0, Math.ceil(x.aoa.length / 2)) } : x))
    json = JSON.stringify(compact)
  }
  return json
}

export async function extractAttendanceFromXlsx(input: {
  fileName: string
  month: string
  sheets: { name: string; aoa: (string | number | boolean | null)[][] }[]
}): Promise<{
  /** 表上写的是哪个月 (YYYY-MM) —— 读不出来是 null, 由调用方用选着的月份兜底。 */
  month: string | null
  records: ExtractedHrRecord[]
  summaries: ExtractedAttendanceSummary[]
  punches: ExtractedPunchDay[]
}> {
  const ai = client()

  const system = `你是一名工厂人事助手，负责读厂里的考勤表。

**先认这张表是哪个月的**，输出到 month，格式 YYYY-MM。
看表头/标题（"2026年8月考勤""8月份出勤汇总""考勤期间 2026-08-01 至 2026-08-31"）、工作表名、文件名、日期列里的日期。
考勤表几乎都是月初做上个月的，所以一定以表上写的为准，不要拿"今天是几月"去猜。
表上和文件名里都完全看不出月份时 month 输出 null。

厂里的考勤表有三种，先判断手上这张是哪一种，再按对应的方式输出（一本里几张表可以各是各的）：

**第一种：汇总表**（打卡机导出的月报最常见）
一人一行，没有日期，只有这个月的合计：出勤天数、出勤小时（也叫上班工时/总工时）、平时加班、周末加班（也叫双休加班/休息日加班）。
这一种输出到 summaries，每人一行：
- name 姓名
- workedDays 出勤天数
- workedHours 出勤小时 / 上班总工时
- otWeekdayHours 平时加班小时
- otWeekendHours 周末加班小时
表里没有的列留 null。有一列叫"加班时长"而同时又有"平时加班""周末加班"两列时，以后两列为准（"加班时长"常常是空的或者重复计的）。
汇总表的 records 输出空数组。

**第二种：流水表**
一人一行、一个月的日期排成一排列（格子里写着当天的加班小时数、请假、迟到），或者一行就是一条记录。
这一种输出到 records，一条一条拆开，summaries 输出空数组。

只输出"有事"的格子，正常上班的日子不要输出任何东西。

**第三种：打卡明细**（打卡机导出的每日打卡记录 / 日报）
一人一天一行（或一人一行、每天一格），写着当天的打卡时间（上班 08:00、下班 20:00，或一格里好几个时间）或者当天的工时/出勤时长。
这一种输出到 punches，**每人每天一条**：
- name 姓名
- date 那一天 YYYY-MM-DD
- in 当天第一次打卡时间，out 当天最后一次打卡时间，一律 24 小时制 HH:MM（"8:02" 输出 "08:02"，"下午5:30" 输出 "17:30"）。不要自己算时长、不要扣午休，系统会按部门扣。
- 只打了一次卡、或者没打卡的那天，in/out 都输出 null。
- hours 只在表上**没有打卡时间、只有当天工时**的时候填那个工时，有打卡时间时 hours 输出 null。
这张表上出现的人，这个月有打卡的每一天都要输出。
打卡明细里如果还标着迟到、早退、请假、加班，同时照第二种的规矩输出到 records。

type 只能是这几个词之一，不要自造：
- 加班 —— 格子里是加班小时数，或写着"加班 2h"、"OT2.5"
- 事假 · 病假 · 工伤 —— 请假，注意区分是哪一种；只写"请假"按事假算
- 迟到 —— 迟到、早退
- 旷工 —— 旷工、缺勤、无故未到
- 违纪 · 重大质量异常 —— 表上明确写了才输出

date 一律输出 YYYY-MM-DD。表里只写"5"、"5日"、"3/5"这种，按你认出的这张表的月份补全年月（认不出时用 ${input.month}）。

hours（时长，小时）：
- 加班、事假、病假、工伤、旷工必须有时长。
- 格子里是纯数字就当小时数（"2.5" = 2.5 小时）。
- 写"半天"按 4 小时，"一天"、"1天"按 8 小时，"0.5天"按 4 小时。
- 迟到、违纪、重大质量异常没有时长，留 null。

name：员工姓名，去掉空格和工号前缀，只留名字。

note：格子里除时长以外的说明，比如"事假 家里有事"里的"家里有事"。没有就 null。

拿不准的宁可不输出。不要输出合计行、表头行、部门行。只给结构化 JSON，不要解释。`

  const userPrompt = [
    `文件名: ${input.fileName}`,
    `页面上选着的月份: ${input.month}（只在表上和文件名里都看不出月份时才用它）`,
    '',
    'Excel 工作表内容（每个工作表为二维数组，按行/列；空行、每行末尾的空格子已去掉）：',
    compactSheetsJson(input.sheets),
  ].join('\n')

  const response = await ai.models.generateContent({
    model: MODEL,
    contents: userPrompt,
    config: {
      systemInstruction: system,
      responseMimeType: 'application/json',
      responseSchema: HR_SCHEMA,
      temperature: 0.1,
    },
  })

  const text = response.text
  if (!text) throw new Error('Gemini returned empty response')
  let parsed: GeminiHrJson
  try {
    parsed = JSON.parse(text) as GeminiHrJson
  } catch (err) {
    throw new Error(
      `Gemini returned non-JSON output: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
  return {
    month:
      typeof parsed.month === 'string' && /^\d{4}-\d{2}$/.test(parsed.month)
        ? parsed.month
        : null,
    records: Array.isArray(parsed.records) ? parsed.records : [],
    summaries: Array.isArray(parsed.summaries) ? parsed.summaries : [],
    punches: Array.isArray(parsed.punches) ? parsed.punches : [],
  }
}

// === 工资名册导入 ===
//
// 厂里定工资是在 Excel 上定的: 一人一行, 综合工资、房补、部门。定完再一个个
// 敲进系统, 五十个人敲一遍, 敲错一个数没人看得出来。
//
// 所以这里把那张表读成名册行。只读**跟着人走**的那几样 —— 姓名、部门、综合
// 工资、房补: 它们定一次管往后每个月。按月变的东西 (加班、餐补、社保、个税)
// 不在这儿, 那些要么来自考勤, 要么在工资条上一个月填一次。

export type ExtractedPayrollRow = {
  name: string
  dept?: string | null
  monthlyCny?: number | null
  housingAllowanceCny?: number | null
  // —— 按月变的那几样。厂里的工资表常常把考勤也抄在同一张表上, 顺手读进来,
  //    省得再单独传一份考勤表。
  workedDays?: number | null
  workedHours?: number | null
  otWeekdayHours?: number | null
  otWeekendHours?: number | null
}

const PAYROLL_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    rows: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          dept: { type: Type.STRING, nullable: true },
          monthlyCny: { type: Type.NUMBER, nullable: true },
          housingAllowanceCny: { type: Type.NUMBER, nullable: true },
          workedDays: { type: Type.NUMBER, nullable: true },
          workedHours: { type: Type.NUMBER, nullable: true },
          otWeekdayHours: { type: Type.NUMBER, nullable: true },
          otWeekendHours: { type: Type.NUMBER, nullable: true },
        },
        required: ['name'],
        propertyOrdering: [
          'name',
          'dept',
          'monthlyCny',
          'housingAllowanceCny',
          'workedDays',
          'workedHours',
          'otWeekdayHours',
          'otWeekendHours',
        ],
      },
    },
  },
  required: ['rows'],
}

export async function extractPayrollFromXlsx(input: {
  fileName: string
  sheets: { name: string; aoa: (string | number | boolean | null)[][] }[]
}): Promise<ExtractedPayrollRow[]> {
  const ai = client()

  const system = `你是一名工厂人事助手，负责把工资表读成一行一行的员工名册。

每个员工一行，输出这四样：
- name 姓名。去掉空格和工号前缀，只留名字。
- dept 部门。列名常见的有"部门""岗位""工段""车间"。找不到留 null。
- monthlyCny 综合工资。列名常见的有"综合工资""月薪""工资""基本工资+补贴合计""月工资总额"。只要那个总数，单位元，去掉 ¥ 和逗号。找不到留 null。
- housingAllowanceCny 房补。列名常见的有"房补""住房补贴""租房补贴""住宿补贴"。找不到留 null。

这张表上如果还抄了考勤，一并读出来（没有就全留 null）：
- workedDays 出勤天数
- workedHours 实际出勤小时。列名常见的有"出勤小时""实际出勤小时""上班工时""出勤工时""总工时"。
- otWeekdayHours 平时加班小时
- otWeekendHours 周末加班小时。列名常见的有"周末加班""双休加班""休息日加班"。
同时有"加班时长"和"平时加班/周末加班"时，以后两列为准。

注意：
- 跳过表头行、合计行、小计行、空行、部门分隔行。
- 一张表里如果同时有"综合工资"和"实发工资"，要的是**综合工资**（发之前那个总盘子），不是实发。
- 同时有"基本工资"和"综合工资"时，要综合工资；只有基本工资那一列时，那一列就当综合工资。
- 数字就是数字，不要带单位。拿不准的留 null，不要猜。

只给结构化 JSON，不要解释。`

  const userPrompt = [
    `文件名: ${input.fileName}`,
    '',
    'Excel 工作表内容（每个工作表为二维数组，按行/列）：',
    JSON.stringify(input.sheets, null, 2),
  ].join('\n')

  const response = await ai.models.generateContent({
    model: MODEL,
    contents: userPrompt,
    config: {
      systemInstruction: system,
      responseMimeType: 'application/json',
      responseSchema: PAYROLL_SCHEMA,
      temperature: 0.1,
    },
  })

  const text = response.text
  if (!text) throw new Error('Gemini returned empty response')
  try {
    const parsed = JSON.parse(text) as { rows?: ExtractedPayrollRow[] }
    return Array.isArray(parsed.rows) ? parsed.rows : []
  } catch (err) {
    throw new Error(
      `Gemini returned non-JSON output: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

// ─── 付款凭证 (银行回单 / 转账截图) ────────────────────────────────────────
//
// 付外协的钱, 手上有的是一张回单截图。以前记一笔付款得对着截图一个字一个字
// 抄: 日期、金额、对方户名。这里让机器先读一遍, 填进表单, 人看一眼对不对再
// 点「记付款」—— 机器只负责少打字, 拍板的还是人。

export type ExtractedPaymentProof = {
  /** 付款日期 YYYY-MM-DD, 读不出是 null */
  date: string | null
  /** 付款金额, 元 */
  amountCny: number | null
  /** 收款方户名 —— 拿来跟供应商名对一下 */
  payee: string | null
  /** 一句摘要: 哪家银行 / 用途 / 流水号 */
  memo: string | null
}

const PAYMENT_PROOF_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    date: { type: Type.STRING, nullable: true },
    amountCny: { type: Type.NUMBER, nullable: true },
    payee: { type: Type.STRING, nullable: true },
    memo: { type: Type.STRING, nullable: true },
  },
  required: ['date', 'amountCny', 'payee', 'memo'],
}

export async function extractPaymentProof(input: {
  base64: string
  mimeType: string
}): Promise<ExtractedPaymentProof> {
  const ai = client()
  const system = `你是工厂财务助手。用户给你一张付款凭证：银行电子回单、网银转账成功截图、手机银行/支付宝/微信转账截图，或者这类东西的 PDF。

读出这四样：
- date 付款日期，格式 YYYY-MM-DD。只有月日没有年份时，按今天 ${today()} 所在的年份补。
- amountCny 付款金额，单位元，纯数字，不带 ¥ 和逗号。有大写金额和小写金额时以小写为准。
- payee 收款方户名（收款人 / 对方户名 / 收款单位）。
- memo 一句话摘要：付款银行、用途/附言、流水号里有的就写，最多 40 个字。

读不出来的留 null，不要猜。只给结构化 JSON。`

  const response = await ai.models.generateContent({
    model: MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: input.mimeType, data: input.base64 } },
          { text: '这是一张付款凭证，请读出日期、金额、收款方和摘要。' },
        ],
      },
    ],
    config: {
      systemInstruction: system,
      responseMimeType: 'application/json',
      responseSchema: PAYMENT_PROOF_SCHEMA,
      temperature: 0.1,
    },
  })
  const text = response.text
  if (!text) throw new Error('Gemini returned empty response')
  const o = JSON.parse(text) as Partial<ExtractedPaymentProof>
  const date =
    typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : null
  const amount =
    typeof o.amountCny === 'number' && Number.isFinite(o.amountCny) && o.amountCny > 0
      ? Math.round(o.amountCny * 100) / 100
      : null
  return {
    date,
    amountCny: amount,
    payee: typeof o.payee === 'string' && o.payee.trim() ? o.payee.trim() : null,
    memo: typeof o.memo === 'string' && o.memo.trim() ? o.memo.trim().slice(0, 60) : null,
  }
}

// ─── 采购小票 (食堂, lib/canteen) ──────────────────────────────────────────
//
// 食堂买菜拿回来的小票、收据、送货单、手写的单子, 拍一张传上来, 机器先把一样
// 一样列出来 (于海伟 2026-12-04: 根据凭证识别列出采购清单)。人过一眼、改一改
// 再记入 —— 机器只负责少打字。

export type ExtractedReceiptItem = {
  item: string
  qty: number | null
  unit: string | null
  unitPrice: number | null
  amountCny: number | null
}

export type ExtractedReceipt = {
  /** 小票上的日期 YYYY-MM-DD, 读不出是 null */
  date: string | null
  items: ExtractedReceiptItem[]
}

const RECEIPT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    date: { type: Type.STRING, nullable: true },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          item: { type: Type.STRING },
          qty: { type: Type.NUMBER, nullable: true },
          unit: { type: Type.STRING, nullable: true },
          unitPrice: { type: Type.NUMBER, nullable: true },
          amountCny: { type: Type.NUMBER, nullable: true },
        },
        propertyOrdering: ['item', 'qty', 'unit', 'unitPrice', 'amountCny'],
        required: ['item', 'qty', 'unit', 'unitPrice', 'amountCny'],
      },
    },
  },
  propertyOrdering: ['date', 'items'],
  required: ['date', 'items'],
}

export async function extractReceiptItems(input: {
  base64: string
  mimeType: string
}): Promise<ExtractedReceipt> {
  const ai = client()
  const system = `你是工厂食堂的记账助手。用户给你一张采购凭证：超市/菜场小票、收据、送货单、手写的采购单，或者付款截图、PDF。

把买的东西一样一行列出来：
- item 品名（照凭证上写的，去掉货号条码）。
- qty 数量，纯数字；unit 单位（斤、公斤、箱、袋、个…）。
- unitPrice 单价，元，纯数字。
- amountCny 这一样的金额，元，纯数字。有数量和单价没有金额时，用数量 × 单价。
- date 凭证上的日期，格式 YYYY-MM-DD；只有月日没有年份时按今天 ${today()} 所在的年份补；读不出来是 null。

合计、找零、优惠、积分、支付方式这些行不要列。读不出来的格子留 null，不要猜。凭证上什么也读不出来就给空数组。只给结构化 JSON。`

  const response = await ai.models.generateContent({
    model: MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: input.mimeType, data: input.base64 } },
          { text: '这是一张食堂采购凭证，请把买的东西一样一行列出来。' },
        ],
      },
    ],
    config: {
      systemInstruction: system,
      responseMimeType: 'application/json',
      responseSchema: RECEIPT_SCHEMA,
      temperature: 0.1,
    },
  })
  const text = response.text
  if (!text) throw new Error('Gemini returned empty response')
  const o = JSON.parse(text) as { date?: unknown; items?: unknown }
  const n = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null
  const items = (Array.isArray(o.items) ? o.items : []).flatMap((x): ExtractedReceiptItem[] => {
    if (typeof x !== 'object' || x === null) return []
    const r = x as Record<string, unknown>
    const item = typeof r.item === 'string' ? r.item.trim().slice(0, 80) : ''
    if (!item) return []
    const qty = n(r.qty)
    const unitPrice = n(r.unitPrice)
    const amount = n(r.amountCny) ?? (qty !== null && unitPrice !== null ? Math.round(qty * unitPrice * 100) / 100 : null)
    return [
      {
        item,
        qty,
        unit: typeof r.unit === 'string' && r.unit.trim() ? r.unit.trim().slice(0, 10) : null,
        unitPrice,
        amountCny: amount,
      },
    ]
  })
  return {
    date: typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : null,
    items: items.slice(0, 100),
  }
}

// ─── 报工单识图 (报工 · 识图) ────────────────────────────────────────────
//
// 车间手写 / 打印的报工单、白板、记录本拍一张传上来, 照原样认成一张表 (于海伟
// 2026-12-19: 上传图片能识别图片内容, 可生成表格)。表头照单子上的来, 不套固
// 定格式 —— 各班组的单子长得都不一样。只认不记: 人看过、改过再导出。

export type ExtractedTable = {
  /** 单子上的标题 / 日期 / 班组那一行, 没有就空串 */
  title: string
  headers: string[]
  rows: string[][]
}

const TABLE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    headers: { type: Type.ARRAY, items: { type: Type.STRING } },
    rows: {
      type: Type.ARRAY,
      items: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
  },
  propertyOrdering: ['title', 'headers', 'rows'],
  required: ['title', 'headers', 'rows'],
}

export async function extractTableFromImage(input: {
  base64: string
  mimeType: string
}): Promise<ExtractedTable> {
  const ai = client()
  const system = `你是${BRAND.legalName}车间的报工录入助手。用户给你一张图：手写或打印的报工单、生产记录、交接本、白板，或者手机截图。

把图上的内容整理成一张表：
- headers 表头：单子上有表头就照抄；没有表头就按内容起简短的列名，常见的有 日期、工号、零件、工序、数量、姓名、班组、机台、工时、备注。
- rows 每一行是一条记录，格子数和 headers 一样多，顺序对应。数字照写，不要加单位以外的字。
- 照图上写的抄，手写字认不准的照最像的写，后面加「?」；空着的格子给空串。不要编造图上没有的内容。
- 合计、签字、页脚这类行不要放进 rows；签字人、合计数可以写进 title。
- title：单子的标题、日期、班组这类表头上方的信息，一行写完；没有就空串。
- 日期统一写成 YYYY-MM-DD；只有月日时按今天 ${today()} 所在的年份补。
图上没有可以整理的内容就给空的 headers 和 rows。只给结构化 JSON。`

  const response = await ai.models.generateContent({
    model: MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: input.mimeType, data: input.base64 } },
          { text: '把这张图上的内容整理成一张表。' },
        ],
      },
    ],
    config: {
      systemInstruction: system,
      responseMimeType: 'application/json',
      responseSchema: TABLE_SCHEMA,
      temperature: 0.1,
    },
  })
  const text = response.text
  if (!text) throw new Error('Gemini returned empty response')
  const o = JSON.parse(text) as { title?: unknown; headers?: unknown; rows?: unknown }
  const str = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 200) : typeof v === 'number' ? String(v) : '')
  const headers = (Array.isArray(o.headers) ? o.headers : []).map(str).slice(0, 30)
  const width = headers.length
  const rows = (Array.isArray(o.rows) ? o.rows : [])
    .flatMap((r): string[][] => {
      if (!Array.isArray(r)) return []
      const cells = r.map(str)
      if (cells.every((c) => !c)) return []
      const fit = width > 0 ? cells.slice(0, width) : cells
      while (fit.length < width) fit.push('')
      return [fit]
    })
    .slice(0, 300)
  const cols = width || Math.max(0, ...rows.map((r) => r.length))
  return {
    title: str(o.title),
    headers: width ? headers : Array.from({ length: cols }, (_, i) => `第${i + 1}列`),
    rows: rows.map((r) => (r.length < cols ? [...r, ...Array(cols - r.length).fill('')] : r)),
  }
}

// === 气泡图: 2D 图纸上的检验项 (质量 · 气泡图, lib/balloon) ===

export type DrawingDim = {
  spec: string
  kind: '尺寸' | '形位' | '粗糙度' | '角度' | '其他'
  nominal: string
  tolUp: string
  tolDown: string
  /** 这一项标注在图上的位置, 0~1000 归一化: [ymin, xmin, ymax, xmax]。 */
  box: [number, number, number, number]
}

const DRAWING_DIMS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          spec: { type: Type.STRING },
          kind: { type: Type.STRING, enum: ['尺寸', '形位', '粗糙度', '角度', '其他'] },
          nominal: { type: Type.STRING },
          tolUp: { type: Type.STRING },
          tolDown: { type: Type.STRING },
          box_2d: { type: Type.ARRAY, items: { type: Type.NUMBER } },
        },
        propertyOrdering: ['spec', 'kind', 'nominal', 'tolUp', 'tolDown', 'box_2d'],
        required: ['spec', 'kind', 'nominal', 'tolUp', 'tolDown', 'box_2d'],
      },
    },
    appearance: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          item: { type: Type.STRING },
          req: { type: Type.STRING },
        },
        propertyOrdering: ['item', 'req'],
        required: ['item', 'req'],
      },
    },
  },
  propertyOrdering: ['items', 'appearance'],
  required: ['items', 'appearance'],
}

export type DrawingAppearance = { item: string; req: string }

const DRAWING_MODELS = ['gemini-3-flash', 'gemini-3-flash-preview', MODEL]

export async function extractDrawingDims(input: {
  base64: string
  mimeType: string
}): Promise<{ dims: DrawingDim[]; appearance: DrawingAppearance[] }> {
  const ai = client()
  const system = `你是机加工厂的质检工程师。用户给你一张 2D 工程图纸 (可能是截图或扫描件)。
把图上所有需要检验的标注一项一项列出来, 做检验气泡图用:
- 线性尺寸、直径 (Ø)、半径 (R)、带公差的尺寸、配合尺寸 (H7、F8、g6…)、倒角 (2×45°、C1)、角度、
  形位公差框 (平行度、垂直度、同轴度、跳动、位置度…)、表面粗糙度 (Ra、Rz)。
- 不要列: 标题栏、技术要求文字、剖面/视图名称 (A、B、A-A)、基准字母本身、图框坐标、序号。
- 同一个标注只列一次。

每一项给:
- spec: 图上写的原文, 尽量照抄, 如 "Ø40 H7"、"35.2 +0.2/0"、"74.2±0.05"、"Rz 2.5"、"↗ 0.05 A"、"2×45°"、"20°"。
- kind: 尺寸 / 形位 / 粗糙度 / 角度 / 其他。倒角归尺寸。
- nominal: 名义值, 纯数字 (不带 Ø、R、mm)。形位公差和粗糙度写公差值本身, 如 0.05、2.5。倒角写长度。
- tolUp / tolDown: 上下偏差, 带正负号的数字, 如 "+0.2"、"0"、"-0.05"。
  配合代号 (H7、F8、g6…) 按 ISO 286 查出偏差填上。没有标公差的写 "" (空)。形位、粗糙度两项都写 ""。
- box_2d: 这一项标注文字在图上的位置, [ymin, xmin, ymax, xmax], 按图片宽高归一化到 0~1000。
  框要紧紧贴住标注的那几个字 (数字、Ø、公差、配合代号、形位公差框本身), 不要包括尺寸线、箭头、引出线和空白。
  位置要准 —— 检验员要按这个位置在图上贴编号。

另外列出外观检验项 appearance —— 从技术要求、注释、标题栏里找跟外观有关的要求, 一条一项:
- item: 检验项目, 简短, 如 表面处理、颜色、打标/刻字、倒角/锐边、毛刺、外观缺陷、清洁/包装。
- req: 要求, 照图上原话写, 如 "黑色阳极氧化"、"此处居中激光打标 \"IBEX 320L / 335L\", 清晰"、"轮廓一圈 C0.6"、"锐边倒钝, 去毛刺"。
- 只列图上真写了的; 尺寸精度、"按三维加工"这类不是外观的不要列。图上一条都没有就给空数组。
只给结构化 JSON。`
  // 位置要准, 先用看图更细的那个模型, 高分辨率看 (图纸上的小字、公差多);
  // 这个项目里调不通就退回平时那个 (于海伟 2026-11-21: 气泡定位有偏差)。
  let text: string | undefined
  let lastErr: unknown
  for (const model of DRAWING_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: input.mimeType, data: input.base64 } },
              { text: '列出这张图纸上所有要检验的标注和它们的位置。' },
            ],
          },
        ],
        config: {
          systemInstruction: system,
          responseMimeType: 'application/json',
          responseSchema: DRAWING_DIMS_SCHEMA,
          temperature: 0.1,
          mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
        },
      })
      text = response.text
      if (text) break
    } catch (e) {
      lastErr = e
    }
  }
  if (!text && lastErr) throw lastErr
  if (!text) throw new Error('识图没有返回结果')
  const o = JSON.parse(text) as { items?: unknown[]; appearance?: unknown[] }
  const kinds = ['尺寸', '形位', '粗糙度', '角度', '其他'] as const
  const str = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 60) : '')
  const out: DrawingDim[] = []
  for (const raw of o.items ?? []) {
    if (typeof raw !== 'object' || raw === null) continue
    const r = raw as Record<string, unknown>
    const b = Array.isArray(r.box_2d) ? r.box_2d.map(Number) : []
    if (b.length !== 4 || b.some((v) => !Number.isFinite(v))) continue
    const clamp = (v: number) => Math.min(1000, Math.max(0, v))
    out.push({
      spec: str(r.spec),
      kind: kinds.includes(r.kind as (typeof kinds)[number]) ? (r.kind as DrawingDim['kind']) : '尺寸',
      nominal: str(r.nominal),
      tolUp: str(r.tolUp),
      tolDown: str(r.tolDown),
      box: [clamp(b[0]), clamp(b[1]), clamp(b[2]), clamp(b[3])],
    })
  }
  const appearance: DrawingAppearance[] = []
  for (const raw of o.appearance ?? []) {
    if (typeof raw !== 'object' || raw === null) continue
    const r = raw as Record<string, unknown>
    const item = typeof r.item === 'string' ? r.item.trim().slice(0, 40) : ''
    const req = typeof r.req === 'string' ? r.req.trim().slice(0, 200) : ''
    if (item || req) appearance.push({ item: item || '外观', req })
  }
  return { dims: out.slice(0, 200), appearance: appearance.slice(0, 30) }
}
