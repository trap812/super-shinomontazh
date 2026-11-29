import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Супер шиномонтаж 24 — онлайн-запись в Санкт-Петербурге", description: "Шиномонтаж на Ленинском проспекте, 141. Круглосуточно. Сезонная смена шин, ремонт проколов, балансировка. Выберите день и оставьте заявку онлайн. Время визита согласуем по телефону.", icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" } };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="ru"><body>{children}</body></html>; }

