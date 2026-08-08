import path from 'node:path'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createUsageMeter } from './vite/usageMeter'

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
  const meter = createUsageMeter()

  return {
    plugins: [react(), tailwindcss()],
    base: mode === 'production' ? '/tongue-knight/' : '/',
    // 로컬 중계(local 모드) 전용 신호 2종. **사람이 .env에 적는 값이 아니다** — dev 서버가
    // 자기 상태를 클라이언트에 알려주는 것이라 여기서만 주입한다. 비밀 값도 아니다.
    //
    //   LOCAL_RELAY  프록시가 실제로 섰는가. 자격증명이 없으면 서지 않으므로(server.proxy)
    //                이 값이 곧 "local 모드를 켜도 되는가"다
    //   LOCAL_AUTH   그 자격증명의 유형. 로컬 중계는 본문을 건드리지 않는 순수 프록시라
    //                OAuth system 접두를 클라이언트가 붙여야 한다 (원격 중계는 람다가 붙인다)
    //
    // **serve 한정** — 빌드에 넣으면 빌드 머신의 로컬 .env가 배포물의 동작을 결정한다
    // (셀프리뷰 P1). 프로덕션 빌드에서 이 값들은 undefined이고, 그래야 맞다.
    define:
      command === 'serve'
        ? {
            'import.meta.env.VITE_GM_LOCAL_RELAY': JSON.stringify(credential ? 'true' : ''),
            'import.meta.env.VITE_GM_LOCAL_AUTH': JSON.stringify(credential ? (isOauth ? 'oauth' : 'api-key') : ''),
          }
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
                // 상류 응답의 usage를 읽어 **람다였다면 얼마일지**를 터미널에 찍는다.
                // 개발 중에는 local(구독)로 부담 없이 돌리고, 배포는 람다(API 키)라
                // 크레딧을 태운다 — 로컬 실측으로 그쪽 비용을 유추할 수 있어야 한다.
                // 본문은 **엿보기만** 한다. 파이프는 그대로 두므로 응답은 손대지 않는다
                proxy.on('proxyRes', (proxyRes) => {
                  const chunks: Buffer[] = []
                  proxyRes.on('data', (c: Buffer) => chunks.push(c))
                  proxyRes.on('end', () => meter.record(Buffer.concat(chunks).toString('utf8')))
                })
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
                  // 압축을 끈다 — 계측기가 본문을 읽어야 한다. 압축된 채로 오면 파싱이
                  // 실패하고 사용량이 통째로 사라진다 (로컬 왕복이라 대역폭은 무의미)
                  proxyReq.setHeader('accept-encoding', 'identity')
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
