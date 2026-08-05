import path from 'node:path'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// GitHub Pages는 https://<org>.github.io/tongue-knight/ 하위 경로로 서빙됨
export default defineConfig(({ mode, command }) => {
  // ── dev 로컬 GM 중계 (/gm-relay) — Lambda 중계(ray)가 서기 전까지의 대역 ──
  // 자격증명은 dev 서버 프로세스(.env, gitignore)에만 있고 번들·브라우저에 노출되지
  // 않는다. 브라우저 쪽 Anthropic SDK는 자리표시 자격증명으로 이 경로를 부르고,
  // 여기서 실제 값을 주입해 Anthropic으로 전달한다 (docs/GM-ENGINE-INTEGRATION.md).
  // LAN 노출 방어: 중계는 loopback 발 요청만 받는다 (아래 proxyReq 가드) — `--host`로
  // dev 서버가 LAN에 열려도 같은 네트워크의 타 기기가 이 키를 태울 수 없다 (Codex 리뷰 P1).
  const env = loadEnv(mode, process.cwd(), '')
  const credential = (env.ANTHROPIC_API_KEY ?? '').trim()
  // OAuth 토큰(sk-ant-oat/ort)은 API 키와 전송 방식이 다르다 — Bearer + beta 헤더
  // (packages/prompt-engine/src/provider/anthropic-auth.ts)
  const isOauth = credential.startsWith('sk-ant-oat') || credential.startsWith('sk-ant-ort')

  return {
    plugins: [react(), tailwindcss()],
    base: mode === 'production' ? '/tongue-knight/' : '/',
    // 자격증명 "유형"만 클라이언트에 노출 — OAuth 모드는 드라이버가 전용 system 접두를
    // 붙여야 상위 모델이 열린다 (anthropic-auth OAUTH_SYSTEM_PREFIX). 값 자체는 비밀 아님.
    // **dev 서버(serve) 한정** — 빌드에 넣으면 빌드 머신의 자격증명 유형이 배포물에
    // 박힌다 (프로덕션 동작을 로컬 .env가 결정 — 셀프리뷰 P1). 프로덕션은 빌드 환경의
    // 일반 VITE_GM_AUTH_MODE 변수로 명시 설정한다 (.env.example)
    define:
      command === 'serve'
        ? { 'import.meta.env.VITE_GM_AUTH_MODE': JSON.stringify(credential ? (isOauth ? 'oauth' : 'api-key') : '') }
        : undefined,
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    server: {
      proxy: credential
        ? {
            '/gm-relay': {
              target: 'https://api.anthropic.com',
              changeOrigin: true,
              rewrite: (p) => p.replace(/^\/gm-relay/, ''),
              configure(proxy) {
                proxy.on('proxyReq', (proxyReq, req, res) => {
                  // loopback 전용 — `--host`로 LAN에 열려도 타 기기는 이 중계를 못 쓴다.
                  // 자격증명 주입 전에 자르므로 거부된 요청은 키 근처에도 못 간다 (Codex 리뷰 P1)
                  const remote = req.socket.remoteAddress ?? ''
                  const isLoopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
                  if (!isLoopback) {
                    proxyReq.destroy()
                    res.statusCode = 403
                    res.setHeader('content-type', 'application/json')
                    res.end('{"error":"gm-relay는 loopback 전용입니다"}')
                    return
                  }
                  // 브라우저가 보낸 자리표시 자격증명을 지우고 실제 값을 주입한다
                  proxyReq.removeHeader('x-api-key')
                  proxyReq.removeHeader('authorization')
                  // 브라우저 지문 제거 — Origin 등이 남으면 Anthropic이 CORS 요청으로
                  // 판정해 조직 설정에 따라 401로 거부한다 (실호출로 확인).
                  // 중계의 본분: 밖으로 나가는 요청은 서버발 요청이어야 한다
                  proxyReq.removeHeader('origin')
                  proxyReq.removeHeader('referer')
                  proxyReq.removeHeader('cookie')
                  proxyReq.removeHeader('anthropic-dangerous-direct-browser-access')
                  for (const name of proxyReq.getHeaderNames()) {
                    if (name.startsWith('sec-')) proxyReq.removeHeader(name)
                  }
                  if (isOauth) {
                    proxyReq.setHeader('authorization', `Bearer ${credential}`)
                    const prev = proxyReq.getHeader('anthropic-beta')
                    const parts = ([] as (string | number)[]).concat(prev ?? []).map(String)
                    if (!parts.some((p) => p.includes('oauth-2025-04-20'))) parts.push('oauth-2025-04-20')
                    proxyReq.setHeader('anthropic-beta', parts.join(','))
                  } else {
                    proxyReq.setHeader('x-api-key', credential)
                  }
                })
              },
            },
          }
        : undefined,
    },
    test: {
      passWithNoTests: true,
    },
  }
})
