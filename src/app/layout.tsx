import type { Metadata } from "next";
import { Onest } from "next/font/google";
import "./globals.css";

const onest = Onest({
  subsets: ["latin", "cyrillic"],
  weight: "variable",
  variable: "--font-onest",
  display: "swap",
});

export const metadata: Metadata = {
  title: "На слух",
  description: "Что включить послушать, пока заняты руки: аудиокниги, подкасты и YouTube-каналы.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={onest.variable}>
      <body>{children}</body>
    </html>
  );
}
