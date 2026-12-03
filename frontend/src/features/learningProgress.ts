import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import type { LearningChange } from '../api/contracts'

export function useLearningProgress(id: string, enabled = true) {
  const client = useQueryClient()
  const key = ['snapshot', id, 'learning-progress']
  const progress = useQuery({
    queryKey: key, enabled,
    queryFn: ({ signal }) => api.learningState(id, signal),
  })
  const save = useMutation({
    scope: { id: 'learning:' + id },
    mutationFn: (change: LearningChange) => api.changeLearning(id, change),
    onSuccess: async (state) => {
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, state)
    },
  })
  return { progress, save }
}
