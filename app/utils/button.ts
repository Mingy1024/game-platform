/**
 * 全站按鈕外觀（AppButton 用這個；需要直接寫 <button> 的地方，例如要 ref 拿焦點，也用這個）。
 * - primary：朱紅實心，每個畫面只給最重要的一個動作
 * - secondary：白底朱紅框
 * - quiet：淺面板底（頁首「我的紀錄」等）
 * - outline：白底細框
 * - danger：刪除等危險操作
 * - dangerOutline：白底細框、危險色字（「刪除帳號」入口）
 * - ghost：只有文字
 */
const variants = {
  primary: "bg-action text-on-action hover:bg-action-deep",
  secondary: "bg-card text-hl shadow-[inset_0_0_0_2px_var(--hl)] hover:bg-panel",
  quiet: "bg-panel text-ink hover:bg-hero",
  outline: "bg-card text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-panel",
  danger: "bg-danger text-on-action hover:bg-action-deep",
  dangerOutline: "bg-card text-danger shadow-[inset_0_0_0_1px_var(--line)] hover:bg-panel",
  ghost: "bg-transparent px-0.5! text-hl hover:underline underline-offset-4",
} as const;

const sizes = {
  md: "min-h-11 px-[18px] py-2.5 text-[15px] rounded-[10px]",
  lg: "min-h-13 px-[26px] py-3 text-[17px] rounded-xl",
} as const;

export type ButtonVariant = keyof typeof variants;
export type ButtonSize = keyof typeof sizes;

export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md", block = false): string {
  return `press inline-flex cursor-pointer items-center justify-center gap-[7px] whitespace-nowrap text-center font-extrabold leading-tight no-underline disabled:cursor-not-allowed disabled:opacity-55 ${variants[variant]} ${sizes[size]} ${block ? "w-full" : ""}`;
}
