import type { Metadata } from 'next'
import { DM_Mono, DM_Sans } from 'next/font/google'
import { Providers } from '@/lib/providers'
import './globals.css'

// Self-hosted by Next.js at build time; exposed as CSS variables used by globals.css
const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans', display: 'swap' })
const dmMono = DM_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-dm-mono', display: 'swap' })

export const metadata: Metadata = {
  title: 'EduVerse — Integrated Campus Management Platform',
  description: 'EduVerse unifies attendance, timetables, learning materials, assignments, quizzes, coding exams, marks, and counseling into one integrated campus platform.',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning className={`${dmSans.variable} ${dmMono.variable}`}>
      <body className="min-h-screen antialiased">
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  )
}
