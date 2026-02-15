'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { getProjects, getProject, createProject, type Project } from '@/lib/api'

interface UseProjectsReturn {
  projects: Project[]
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
  create: (name: string) => Promise<Project>
}

export function useProjects(): UseProjectsReturn {
  const [projects, setProjects] = useState<Project[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchProjects = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setProjects([])
        return
      }

      const data = await getProjects(session.access_token)
      setProjects(data)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch projects'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [])

  const create = useCallback(async (name: string): Promise<Project> => {
    const supabase = createClient()
    const { data: { session } } = await supabase.auth.getSession()

    if (!session?.access_token) {
      throw new Error('Not authenticated')
    }

    const project = await createProject(session.access_token, { name })
    setProjects(prev => [...prev, project])
    return project
  }, [])

  useEffect(() => {
    fetchProjects()
  }, [fetchProjects])

  return {
    projects,
    isLoading,
    error,
    refresh: fetchProjects,
    create,
  }
}

interface UseProjectReturn {
  project: Project | null
  isLoading: boolean
  error: Error | null
  refresh: () => Promise<void>
}

export function useProject(projectId: string): UseProjectReturn {
  const [project, setProject] = useState<Project | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const fetchingRef = useRef(false)

  const fetchProject = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session?.access_token) {
        setProject(null)
        return
      }

      const data = await getProject(session.access_token, projectId)
      setProject(data)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch project'))
    } finally {
      setIsLoading(false)
      fetchingRef.current = false
    }
  }, [projectId])

  useEffect(() => {
    fetchProject()
  }, [fetchProject])

  return {
    project,
    isLoading,
    error,
    refresh: fetchProject,
  }
}
