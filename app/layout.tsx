import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Codex 个人任务面板",
  description: "以看板为事实来源，让 Codex 按项目状态自动推进任务。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
