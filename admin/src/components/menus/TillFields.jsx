// src/components/menus/TillFields.jsx
//
// The till (POS) fields on the Menus page's section and dish panels:
//   section: course (its dishes' default) and button colour
//   dish:    kitchen name, course and colour of its own
// Courses are company-wide (Store tech, Courses). These fields only
// matter on the till; the website, print and online ordering ignore them.
// Combos (a dish's kind and steps) are edited in ComboEditor.jsx.
// Saved with the menu (Menus.jsx's save payload lists them).

import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { Swatch } from '@/components/ColourPicker'
import { Btn, Field, Pick, inputCls } from '@/components/kit'

const COLOURS = [['#2563eb', 'Blue'], ['#16a34a', 'Green'], ['#d97706', 'Amber'], ['#dc2626', 'Red'], ['#7c3aed', 'Purple'], ['#0891b2', 'Teal'], ['#db2777', 'Pink'], ['#4b5563', 'Grey']]

/** Company courses, or null when the person can't see Store tech. */
export function useTillCourses() {
  const api = useApi()
  const { canView } = usePermission('pos_setup')
  const { data } = useQuery({
    queryKey: ['pos-courses'], queryFn: () => api.get('/pos/courses'), retry: false, staleTime: 60_000,
    enabled: canView,
  })
  return (canView && data) || null
}

function ColourRow({ value, onChange, inheritLabel }) {
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Button colour">
      {COLOURS.map(([c, name]) => <Swatch key={c} hex={c} label={name} size="touch" active={value === c} onClick={() => onChange(c)} />)}
      <Btn kind="quiet" disabled={!value} onClick={() => onChange(null)}>{value ? inheritLabel : inheritLabel + ' now'}</Btn>
    </div>
  )
}

const CourseSelect = ({ courses, value, onChange, inheritLabel }) => (
  <Pick value={value || ''} label="Course" className="w-full" onChange={v => onChange(v || null)}
    options={[{ value: '', label: inheritLabel }, ...courses.filter(c => c.is_active || c.id === value).map(c => ({ value: c.id, label: c.name }))]} />
)

export function SectionTillFields({ section, courses, onChange }) {
  if (!courses) return null
  return (
    <div className="space-y-3">
      <Field label="Course" hint="Its dishes go in this course unless a dish has its own.">
        <CourseSelect courses={courses} value={section.pos_course_id} onChange={v => onChange({ pos_course_id: v })} inheritLabel="No course" />
      </Field>
      <Field group label="Button colour">
        <ColourRow value={section.pos_colour || null} onChange={v => onChange({ pos_colour: v })} inheritLabel="Default" />
      </Field>
    </div>
  )
}

export function ItemTillFields({ item, section, courses, onChange }) {
  if (!courses) return null
  const sectionCourse = courses.find(c => c.id === section?.pos_course_id)?.name
  return (
    <div className="space-y-3">
      <Field label="Kitchen name" hint="A shorter one for the tickets. Empty: the dish's own.">
        <input value={item.kitchen_name || ''} maxLength={60} onChange={e => onChange({ kitchen_name: e.target.value || null })} className={inputCls} />
      </Field>
      <Field label="Course">
        <CourseSelect courses={courses} value={item.pos_course_id} onChange={v => onChange({ pos_course_id: v })}
          inheritLabel={sectionCourse ? 'As the section, ' + sectionCourse : 'As the section, no course'} />
      </Field>
      <Field group label="Button colour">
        <ColourRow value={item.pos_colour || null} onChange={v => onChange({ pos_colour: v })} inheritLabel="As the section" />
      </Field>
    </div>
  )
}
