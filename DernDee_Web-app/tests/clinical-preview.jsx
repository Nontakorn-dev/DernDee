import React from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../shared/index.css'
import { ClinicalSession } from '../apps/patient/src/trail-quest/components/clinical/ClinicalSession.tsx'

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <MemoryRouter>
      <Routes>
        <Route path="*" element={<ClinicalSession chapterId="dorsiflexor" stageId={1} allowTouch />} />
      </Routes>
    </MemoryRouter>
  </React.StrictMode>,
)
