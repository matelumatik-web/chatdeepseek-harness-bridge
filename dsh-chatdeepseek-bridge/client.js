/**
 * Browser half of the ChatDeepSeek bridge.
 *
 * The Host cannot see which Session the DSH main view owns because retention
 * is Client-local state. This module observes the Session list and reports
 * the Session retained by `mainView` to the Host over the DSH web server's
 * owner-authenticated same-origin route.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-chatdeepseek-bridge',
  factory() {
    const ACTIVE_SESSION_PATH = '/chatdeepseek-bridge/active-session'

    return {
      inject: ['sessions'],
      apply(ctx) {
        let active = true
        let desired = undefined
        let version = 0
        let confirmed = 0
        let inFlight = false
        let timer = null

        function currentSessionId() {
          const snapshot = ctx.sessions.list.getSnapshot()
          const byId = snapshot && snapshot.byId
          if (!byId || typeof byId !== 'object') return null
          for (const row of Object.values(byId)) {
            if (row && row.retainedBy && (row.retainedBy.mainView || 0) > 0) return row.id || null
          }
          return null
        }

        function schedule(delay) {
          if (!active) return
          if (timer !== null) clearTimeout(timer)
          timer = setTimeout(flush, delay)
        }

        async function flush() {
          timer = null
          if (!active || inFlight || confirmed === version) return
          const sendingVersion = version
          const sendingSession = desired
          inFlight = true
          try {
            const response = await fetch(ACTIVE_SESSION_PATH, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ sessionId: sendingSession }),
            })
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            confirmed = sendingVersion
          } catch {
            if (active) schedule(2000)
          } finally {
            inFlight = false
          }
          if (active && confirmed === sendingVersion && confirmed !== version) schedule(0)
        }

        function sync() {
          const next = currentSessionId()
          if (next === desired) return
          desired = next
          version += 1
          schedule(0)
        }

        ctx.effect(() => {
          const unsubscribe = ctx.sessions.list.subscribe(sync)
          window.addEventListener('focus', sync)
          sync()
          return () => {
            active = false
            unsubscribe()
            window.removeEventListener('focus', sync)
            if (timer !== null) clearTimeout(timer)
          }
        })
      },
    }
  },
})
