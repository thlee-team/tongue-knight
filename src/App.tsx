import { Button } from '@/components/ui/button'

function App() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-4xl font-bold tracking-tight">Tongue Knight</h1>
      <p className="text-muted-foreground">
        AI 게임마스터를 설득해 던전을 돌파하는 인터랙티브 픽션 RPG
      </p>
      <Button disabled>모험 시작 (준비 중)</Button>
    </main>
  )
}

export default App
