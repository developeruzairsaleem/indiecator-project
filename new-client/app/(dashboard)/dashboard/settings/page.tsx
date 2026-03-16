'use client'

import { useEffect, useMemo, useState } from 'react'
import { useUser } from '@/lib/hooks/use-user'
import { updateUserPreferences } from '@/lib/api'
import { createClient } from '@/lib/supabase/client'
import { ECB_SUPPORTED_CURRENCIES, isEcbSupportedCurrency } from '@/lib/ecb-supported-currencies'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Loader2, User, Mail, Save } from 'lucide-react'

export default function SettingsPage() {
  const { user, supabaseUser, isLoading, refresh } = useUser()
  const [name, setName] = useState(user?.name || '')
  const [reportingCurrency, setReportingCurrency] = useState(user?.reportingCurrency || 'USD')
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const hasUnsupportedReportingCurrency = !!user?.reportingCurrency && !isEcbSupportedCurrency(user.reportingCurrency)

  useEffect(() => {
    setName(user?.name || '')
    const normalizedReportingCurrency =
      typeof user?.reportingCurrency === 'string' ? user.reportingCurrency.trim().toUpperCase() : 'USD'
    setReportingCurrency(
      isEcbSupportedCurrency(normalizedReportingCurrency) ? normalizedReportingCurrency : 'USD'
    )
  }, [user?.name, user?.reportingCurrency])
  
  const currencyOptions = useMemo(() => ECB_SUPPORTED_CURRENCIES, [])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  const handleSave = async () => {
    setIsSaving(true)
    setSaveError(null)

    try {
      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session || !supabaseUser?.id) {
        throw new Error('Unable to resolve current session')
      }

      await updateUserPreferences(session.access_token, {
        name,
        reportingCurrency,
      })

      await refresh()
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Failed to save settings')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="max-w-2xl space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Account Settings</h1>
        <p className="text-muted-foreground">
          Manage your account preferences
        </p>
      </div>

      {/* Profile Section */}
      <div className="border border-border bg-card p-6">
        <h3 className="font-bold mb-6">Profile</h3>
        
        <div className="space-y-6">
          <div className="flex items-center gap-6">
            <div className="w-20 h-20 rounded-full bg-muted flex items-center justify-center text-2xl font-bold">
              {user?.avatarUrl ? (
                <img src={user.avatarUrl} alt="Avatar" className="w-full h-full rounded-full object-cover" />
              ) : (
                user?.name?.charAt(0) || user?.email?.charAt(0) || '?'
              )}
            </div>
            <div>
              <p className="font-medium">{user?.name || 'User'}</p>
              <p className="text-sm text-muted-foreground">{user?.email}</p>
            </div>
          </div>

          <Separator />

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name" className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                Display Name
              </Label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="pl-10"
                  placeholder="Your name"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="email" className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                Email Address
              </Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="email"
                  value={user?.email || ''}
                  className="pl-10"
                  disabled
                />
              </div>
              <p className="text-xs text-muted-foreground">Email cannot be changed</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="reporting-currency" className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                Reporting Currency
              </Label>
              <Select
                items={currencyOptions.map((currency) => ({ label: currency, value: currency }))}
                value={reportingCurrency}
                onValueChange={(value) => setReportingCurrency(String(value || 'USD'))}
              >
                <SelectTrigger id="reporting-currency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {currencyOptions.map((currency) => (
                      <SelectItem key={currency} value={currency}>
                        {currency}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Analytics across portfolio, project, and integration views will all use this currency. Only ECB-supported currencies are available.
              </p>
              {hasUnsupportedReportingCurrency ? (
                <p className="text-xs text-amber-600">
                  Your current reporting currency is unsupported by ECB rates. Pick a supported currency and save to restore converted analytics.
                </p>
              ) : null}
            </div>
          </div>

          {saveError ? (
            <p className="text-sm text-destructive">{saveError}</p>
          ) : null}

          <Button onClick={handleSave} disabled={isSaving}>
            {isSaving ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : (
              <Save className="h-4 w-4 mr-2" />
            )}
            Save Changes
          </Button>
        </div>
      </div>

      {/* Danger Zone */}
      <div className="border border-destructive/20 bg-destructive/5 p-6 rounded-lg">
        <h3 className="font-bold text-destructive mb-4">Danger Zone</h3>
        
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium">Delete Account</p>
              <p className="text-sm text-muted-foreground">
                Permanently delete your account and all associated data
              </p>
            </div>
            <Button variant="destructive" size="sm">
              Delete Account
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
