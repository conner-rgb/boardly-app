import { useState } from 'react'
import { supabase } from './supabase.js'

const C = {
  sidebar:  '#2e3a47',
  accent:   '#5a7f78',
  bg:       '#f0ede8',
  border:   '#d8d4cc',
  textDark: '#2c3440',
  textMid:  '#5a6472',
  textLight:'#8a96a4',
  error:    '#9a5050',
  errorBg:  '#f5eaea',
}

export default function AuthScreen() {
  const [mode, setMode]         = useState('signin') // 'signin' | 'signup'
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [name, setName]         = useState('')
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState(null)
  const [success, setSuccess]   = useState(null)

  const handle = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    setSuccess(null)

    if (mode === 'signup') {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { display_name: name || email.split('@')[0] } },
      })
      if (error) {
        setError(error.message)
      } else {
        setSuccess('Account created! Check your email to confirm, then sign in.')
        setMode('signin')
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setError(error.message)
    }

    setLoading(false)
  }

  const inputStyle = {
    width: '100%', padding: '10px 12px', borderRadius: 8,
    border: `1px solid ${C.border}`, outline: 'none', fontSize: 14,
    fontFamily: 'inherit', color: C.textDark, background: 'white',
    boxSizing: 'border-box',
  }

  return (
    <div style={{ minHeight: '100vh', background: C.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Inter', system-ui, sans-serif", padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 400 }}>

        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, background: C.sidebar, borderRadius: 12, padding: '10px 20px' }}>
            <span style={{ fontSize: 22, fontWeight: 900, color: 'white', letterSpacing: -1 }}>✦ Boardly</span>
          </div>
          <p style={{ color: C.textMid, fontSize: 14, marginTop: 12 }}>
            {mode === 'signin' ? 'Welcome back' : 'Create your account'}
          </p>
        </div>

        {/* Card */}
        <div style={{ background: 'white', borderRadius: 14, padding: 28, border: `1px solid ${C.border}`, boxShadow: '0 4px 20px rgba(0,0,0,0.06)' }}>

          {/* Tab switcher */}
          <div style={{ display: 'flex', background: C.bg, borderRadius: 9, padding: 4, marginBottom: 24 }}>
            {['signin', 'signup'].map(m => (
              <button key={m} onClick={() => { setMode(m); setError(null); setSuccess(null); }}
                style={{ flex: 1, padding: '7px 0', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', background: mode === m ? 'white' : 'transparent', color: mode === m ? C.textDark : C.textMid, boxShadow: mode === m ? '0 1px 4px rgba(0,0,0,0.08)' : 'none', transition: 'all 0.15s' }}>
                {m === 'signin' ? 'Sign In' : 'Sign Up'}
              </button>
            ))}
          </div>

          {/* Error / Success */}
          {error && (
            <div style={{ background: C.errorBg, color: C.error, borderRadius: 8, padding: '10px 14px', fontSize: 13, marginBottom: 18 }}>
              {error}
            </div>
          )}
          {success && (
            <div style={{ background: '#e8f0ec', color: '#4a7860', borderRadius: 8, padding: '10px 14px', fontSize: 13, marginBottom: 18 }}>
              {success}
            </div>
          )}

          <form onSubmit={handle} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>

            {mode === 'signup' && (
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: C.textMid, display: 'block', marginBottom: 5 }}>Display Name</label>
                <input type="text" value={name} onChange={e => setName(e.target.value)}
                  placeholder="Your name" style={inputStyle} />
              </div>
            )}

            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: C.textMid, display: 'block', marginBottom: 5 }}>Email</label>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)}
                placeholder="you@example.com" required style={inputStyle} />
            </div>

            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: C.textMid, display: 'block', marginBottom: 5 }}>Password</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)}
                placeholder="••••••••" required minLength={6} style={inputStyle} />
            </div>

            <button type="submit" disabled={loading}
              style={{ background: loading ? C.border : C.accent, color: 'white', border: 'none', borderRadius: 9, padding: '11px 0', cursor: loading ? 'default' : 'pointer', fontSize: 14, fontWeight: 700, fontFamily: 'inherit', marginTop: 4, transition: 'background 0.15s' }}>
              {loading ? 'Please wait…' : mode === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        </div>

        <p style={{ textAlign: 'center', fontSize: 12, color: C.textLight, marginTop: 16 }}>
          Your data is stored securely in Supabase.
        </p>
      </div>
    </div>
  )
}
