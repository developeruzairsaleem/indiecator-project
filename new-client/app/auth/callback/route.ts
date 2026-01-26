import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

export const runtime = 'edge'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = searchParams.get('redirect') || '/dashboard'

  if (code) {
    const cookieStore = await cookies()
    
    // Promise to wait for setAll to complete (it's called async after exchange)
    let resolveSetAll: () => void
    const setAllPromise = new Promise<void>((resolve) => {
      resolveSetAll = resolve
    })
    
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll()
          },
          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(({ name, value, options }) => {
                cookieStore.set(name, value, options)
              })
            } catch {
              // Ignore errors from Server Components
            }
            
            // Signal that setAll has completed
            resolveSetAll()
          },
        },
      }
    )
    
    const { error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error) {
      // Wait for setAll to be called (with timeout fallback)
      await Promise.race([
        setAllPromise,
        new Promise(resolve => setTimeout(resolve, 2000))
      ])
      
      return NextResponse.redirect(`${origin}${next}`)
    }
  }

  return NextResponse.redirect(`${origin}/login?error=Authentication failed`)
}
