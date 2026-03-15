'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Loader2, ExternalLink, Check } from 'lucide-react'
import { getStripeConnectUrl } from '@/lib/api'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

interface Integration {
  id: string
  name: string
  description: string
  status: 'available' | 'coming-soon' | 'connected'
  logo: React.ReactNode
}

const integrations: Integration[] = [
  {
    id: 'stripe',
    name: 'Stripe',
    description: 'Connect your Stripe account for real-time subscription and payment tracking.',
    status: 'available',
    logo: (
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor">
        <path d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z" />
      </svg>
    ),
  },
  {
    id: 'paddle',
    name: 'Paddle',
    description: 'Global payments and subscription management.',
    status: 'coming-soon',
    logo: (
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor">
        <path d="M2.363 7.904v.849a3.95 3.95 0 0 1 3.65 2.425c.198.476.3.987.299 1.502h.791c0-1.04.416-2.037 1.157-2.772a3.962 3.962 0 0 1 2.792-1.149V7.91a3.959 3.959 0 0 1-3.65-2.425 3.893 3.893 0 0 1-.299-1.502h-.791c0 1.04-.416 2.037-1.157 2.772a3.96 3.96 0 0 1-2.792 1.149M13.105 2.51H6.312V0h6.793c4.772 0 8.532 3.735 8.532 8.314 0 4.58-3.76 8.314-8.532 8.314H9.156V24H6.312v-9.882h6.793c3.319 0 5.688-2.352 5.688-5.804 0-3.451-2.37-5.804-5.688-5.804" />
      </svg>
    ),
  },
  {
    id: 'lemonsqueezy',
    name: 'LemonSqueezy',
    description: 'Digital products and SaaS subscription analytics.',
    status: 'coming-soon',
    logo: (
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor">
        <path d="m7.4916 10.835 2.3748-6.5114a3.1497 3.1497 0 0 0-.065-2.3418C9.0315.183 6.9427-.398 5.2928.265 3.643.929 2.71 2.4348 3.512 4.3046l2.8197 6.5615c.219.509.97.489 1.16-.03m1.6798 1.0969 6.5334-2.7758c2.1699-.9219 2.7218-3.6907 1.022-5.2905l-.068-.063c-1.6669-1.5469-4.4217-1.002-5.3706 1.0359L8.3566 11.135c-.234.503.295 1.0199.8159.7979m.373.87 6.6454-2.5119c2.2078-.8349 4.6206.745 4.5886 3.0398l-.002.09c-.048 2.2358-2.3938 3.7376-4.5536 2.9467l-6.6724-2.4418a.595.595 0 0 1-.006-1.1229m-.386 1.9269 6.4375 2.9767a3.2997 3.2997 0 0 1 1.6658 1.6989c.769 1.7998-.283 3.6396-1.9328 4.3016-1.6499.662-3.4097.235-4.2097-1.6359l-2.8027-6.5694c-.217-.509.328-1.009.8419-.772" />
      </svg>
    ),
  },
  {
    id: 'shopify',
    name: 'Shopify',
    description: 'E-commerce analytics and subscription tracking.',
    status: 'coming-soon',
    logo: (
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor">
        <path d="M11.17.83c.136 0 .271.038.405.135-.984.465-2.064 1.639-2.508 3.992-.656.213-1.293.405-1.889.578C7.697 3.75 8.951.84 11.17.84V.83zm1.235 2.949v.135c-.754.232-1.583.484-2.394.736.466-1.777 1.333-2.645 2.085-2.971.193.501.309 1.176.309 2.1zm.539-2.234c.694.074 1.141.867 1.429 1.755-.349.114-.735.231-1.158.366v-.252c0-.752-.096-1.371-.271-1.871v.002zm2.992 1.289c-.02 0-.06.021-.078.021s-.289.075-.714.21c-.423-1.233-1.176-2.37-2.508-2.37h-.115C12.135.209 11.669 0 11.265 0 8.159 0 6.675 3.877 6.21 5.846c-1.194.365-2.063.636-2.16.674-.675.213-.694.232-.772.87-.075.462-1.83 14.063-1.83 14.063L15.009 24l.927-21.166zM11.71 11.305s-.81-.424-1.774-.424c-1.447 0-1.504.906-1.504 1.141 0 1.232 3.24 1.715 3.24 4.629 0 2.295-1.44 3.76-3.406 3.76-2.354 0-3.54-1.465-3.54-1.465l.646-2.086s1.245 1.066 2.28 1.066c.675 0 .975-.545.975-.932 0-1.619-2.654-1.694-2.654-4.359-.034-2.237 1.571-4.416 4.827-4.416 1.257 0 1.875.361 1.875.361l-.945 2.715-.02.01z" />
      </svg>
    ),
  },
]

interface ConnectIntegrationCardProps {
  projectId: string
  onConnect?: (integrationId: string) => void
  connectedProviderIds?: string[]
}

export function ConnectIntegrationCard({ projectId, onConnect, connectedProviderIds = [] }: ConnectIntegrationCardProps) {
  const [connectingId, setConnectingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const supabase = createClient()

  const integrationsForProject = integrations.map((integration) => ({
    ...integration,
    status: connectedProviderIds.includes(integration.id)
      ? 'connected'
      : integration.status,
  }))

  const handleConnect = async (integrationId: string) => {
    if (integrationId !== 'stripe') return

    setConnectingId(integrationId)
    setError(null)

    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) {
        throw new Error('Not authenticated')
      }

      const { url } = await getStripeConnectUrl(session.access_token, projectId)
      onConnect?.(integrationId)
      window.location.href = url
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect')
      setConnectingId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="text-center mb-8">
        <h3 className="text-xl font-bold mb-2">Connect Your Revenue Source</h3>
        <p className="text-muted-foreground">
          Link your payment provider to start syncing your business data.
        </p>
      </div>

      {error && (
        <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-sm font-mono rounded">
          {error}
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        {integrationsForProject.map((integration) => (
          <div
            key={integration.id}
            className={cn(
              "relative p-6 border border-dashed transition-all duration-300 flex flex-col",
              integration.status === 'available'
                ? "border-primary/50 bg-primary/5 hover:border-primary"
                : "border-border/60 bg-card/20"
            )}
          >
            {/* Status Badge */}
            <div className="absolute top-3 right-3">
              {integration.status === 'available' ? (
                <Badge variant="secondary" className="text-[10px] bg-emerald-500/10 text-emerald-500 border-emerald-500/20">
                  Available
                </Badge>
              ) : integration.status === 'connected' ? (
                <Badge variant="secondary" className="text-[10px] bg-primary/10 text-primary border-primary/20">
                  <Check className="h-3 w-3 mr-1" />
                  Connected
                </Badge>
              ) : (
                <Badge variant="secondary" className="text-[10px] bg-amber-500/10 text-amber-500 border-amber-500/20">
                  Coming Soon
                </Badge>
              )}
            </div>

            <div className={cn(
              "p-3 rounded-lg w-fit mb-4",
              integration.status === 'available' ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
            )}>
              {integration.logo}
            </div>

            <h4 className="font-bold text-lg mb-2">{integration.name}</h4>
            <p className="text-sm text-muted-foreground mb-4 flex-1">
              {integration.description}
            </p>

            <Button
              variant={integration.status === 'available' ? 'default' : 'outline'}
              className={cn(
                "w-full",
                integration.status === 'available' && "glow-primary"
              )}
              disabled={integration.status !== 'available' || connectingId === integration.id}
              onClick={() => handleConnect(integration.id)}
            >
              {connectingId === integration.id ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : integration.status === 'connected' ? (
                <>
                  Connected
                  <Check className="ml-2 h-4 w-4" />
                </>
              ) : integration.status === 'available' ? (
                <>
                  Connect
                  <ExternalLink className="ml-2 h-4 w-4" />
                </>
              ) : (
                'Coming Soon'
              )}
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
