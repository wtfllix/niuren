import { ACTION, capacityAction } from "./actions.ts";
import type { Room } from "./voice-rooms/types.ts";
export interface Button { label: string; value: string; }
export interface Card { content: string; actions: string[]; }
export function buildCard(title: string, text: string, buttons: Button[] = [], markdown = false): Card {
  const modules: unknown[] = [
    { type: "header",text: { type: "plain-text",content: title } },
    { type: "section",text: { type: markdown ? "kmarkdown" : "plain-text",content: text } },
  ];
  for (let i = 0; i < buttons.length; i += 4) modules.push({
    type: "action-group",elements: buttons.slice(i,i+4).map(b => ({
      type: "button",theme: b.value === ACTION.CONFIRM ? "danger" : "primary",
      click: "return-val",value: b.value,text: { type: "plain-text",content: b.label },
    })),
  });
  return { content: JSON.stringify([{ type: "card",theme: "primary",size: "lg",modules }]),
    actions: buttons.map(b => b.value) };
}
const dashboardButtons = [
  { label: "👥 邀请牛友",value: ACTION.INVITE },{ label: "🚪 移除成员",value: ACTION.REMOVE },
  { label: "⚙️ 房间设置",value: ACTION.SETTINGS },{ label: "❌ 关闭牛棚",value: ACTION.CLOSE },
];
export function buildCreateRoomCard(fixed = false) {
  return buildCard("🐮 三千牛棚 · 私人牛棚",
    (fixed ? "想和朋友单独聊天、开黑或者看比赛？\n\n" : "") + "创建一个属于自己的私人语音牛棚。\n只有你和受邀牛友可以看到并进入。",
    [{ label: "🏠 创建我的牛棚",value: ACTION.CREATE },
      ...fixed ? [] : [{ label: "❓ 使用帮助",value: ACTION.HELP }]]);
}
export function buildRoomDashboardCard(room: Room, count: number, created = false) {
  return buildCard(created ? "✅ 私人牛棚创建成功" : "🐮 我的私人牛棚",
    "房间：" + room.name + "\n人数：" + count + " / " + room.limit_amount
    + "\n状态：" + (count ? "使用中" : "空闲")
    + (created ? "\n🔒 仅你和受邀成员可见\n现在可以从频道列表进入语音频道啦。" : ""),dashboardButtons);
}
export function buildRoomSettingsCard(room: Room) {
  return buildCard("⚙️ 牛棚设置","房间：" + room.name + "\n人数上限：" + room.limit_amount + "\n音质：正常",[
    { label: "✏️ 修改名称",value: ACTION.RENAME },{ label: "👥 修改人数",value: ACTION.CAPACITY },
    { label: "🔙 返回",value: ACTION.DASHBOARD },
  ]);
}
export function buildCapacityCard(room: Room, max: number) {
  return buildCard("👥 牛棚人数","当前：" + room.limit_amount + " 人",
    [4,6,8,12].filter(n => n <= max).map(n => ({ label: n + " 人",value: capacityAction(n) })));
}
export function buildCloseConfirmationCard() {
  return buildCard("⚠️ 确定关闭私人牛棚？","关闭后：\n• 所有成员将失去访问权限\n• 当前语音频道会被删除\n• 之后可以重新创建",[
    { label: "确认关闭",value: ACTION.CONFIRM },{ label: "取消",value: ACTION.CANCEL },
  ]);
}
export function buildHelpCard() {
  return buildCard("❓ 私人牛棚使用帮助","@我或点击固定菜单创建牛棚。\n每人最多一个，仅房主可以管理。\n邀请、移除、改名的后续消息请发到牛棚服务频道，2 分钟内有效。\n空房连续无人达到配置时间后自动关闭。\n服务器管理员可能绕过频道权限。",[
    { label: "🔙 返回",value: ACTION.DASHBOARD },
  ]);
}
