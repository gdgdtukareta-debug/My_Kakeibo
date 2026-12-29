import type { Metadata, Viewport } from "next";
import { Figtree, Zen_Kaku_Gothic_New } from "next/font/google";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

// 数字と英字
const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

// 日本語（必要な文字の分だけ分割して読み込まれるため、先読みはしない）
const zenKakuGothicNew = Zen_Kaku_Gothic_New({
  variable: "--font-zen-kaku",
  weight: ["400", "700"],
  preload: false,
});

export const metadata: Metadata = {
  title: "3つの財布",
  description: "生活費・特別費・投資の3つに分けて管理する家計簿",
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // .dark は描画前のスクリプトが付けるため、サーバー側のHTMLと差が出る
    <html
      lang="ja"
      className={`${figtree.variable} ${zenKakuGothicNew.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
