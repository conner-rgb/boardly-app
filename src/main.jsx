import React, { useState, useEffect } from 'react'
import ReactDOM from 'react-dom/client'
import { supabase } from './supabase.js'
import App from './boardly.jsx'
import AuthScreen from './AuthScreen.jsx'

function Root() {
  const [session, setSession]   = useState(undefined) // undefined = loading
  const [profile, setProfile]   = useState(null)

  useEffect(() => {
    // Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      if (session) fetchProfile(session.user.id)
    })

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      if (session) fetchProfile(session.user.id)
      else setProfile(null)
    })

    return () => subscription.unsubscribe()
  }, [])

  const fetchProfile = async (userId) => {
    const { data } = await supabase
      .from('profiles')
      .select('id, email, display_name')
      .eq('id', userId)
      .single()
    setProfile(data)
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut()
  }

  // Still loading
  if (session === undefined) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f0ede8', fontFamily: 'Inter, system-ui, sans-serif', color: '#5a6472', fontSize: 14 }}>
        Loading…
      </div>
    )
  }

  if (!session) return <AuthScreen />

  return <App user={session.user} profile={profile} onSignOut={handleSignOut} />
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
)
