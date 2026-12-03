import type { Metadata } from "next";
import { Source_Sans_3, Source_Serif_4 } from "next/font/google";
import "./globals.css";

const sourceSans = Source_Sans_3({
  variable: "--font-source-sans",
  subsets: ["latin"],
});

const sourceSerif = Source_Serif_4({
  variable: "--font-source-serif",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "室內估價工期",
  description: "本機平面圖標註、面積、預算與甘特工具",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="zh-Hant"
      className={`${sourceSans.variable} ${sourceSerif.variable} h-full bg-[#e8edf2] antialiased`}
    >
      <body className="flex min-h-full flex-col bg-[#e8edf2] text-slate-900">
        {children}
      </body>
    </html>
  );
}
