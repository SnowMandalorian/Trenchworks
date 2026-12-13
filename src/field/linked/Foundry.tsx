import { useState } from 'react'

export function Foundry({ submit }: { submit: (data: FormData) => void }) {
  const [operation, choose] = useState('transform')
  const vector = (name: string, values: number[]) => (
    <div>
      {name} · XYZ
      <div className="vector">
        {['X', 'Y', 'Z'].map((axis, i) => (
          <input
            key={axis}
            type="number"
            step="any"
            required
            aria-label={name + ' ' + axis}
            name={name + axis}
            defaultValue={values[i]}
          />
        ))}
      </div>
    </div>
  )
  return (
    <details open>
      <summary>Iron Foundry · native edit</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit(new FormData(e.currentTarget))
        }}
      >
        <select
          aria-label="Operation"
          name="operation"
          value={operation}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="transform">Apply pose · solid</option>
          <option value="component">Extract component</option>
          <option value="cut">Capped plane cut</option>
          <option value="crop">Crop to box</option>
          <option value="union">Union</option>
          <option value="subtract">Subtract</option>
          <option value="intersect">Intersect</option>
        </select>
        {operation === 'component' && (
          <label>
            By source volume · 0 is largest
            <input type="number" name="index" min="0" required defaultValue={0} />
          </label>
        )}
        {operation === 'cut' && (
          <>
            <small>Keep the side the normal points toward.</small>
            {vector('normal', [0, 0, 1])}
            {vector('point', [0, 0, 1.5])}
          </>
        )}
        {operation === 'crop' && (
          <>
            {vector('min', [-40, -40, 0])}
            {vector('max', [40, 40, 30])}
          </>
        )}
        {['union', 'subtract', 'intersect'].includes(operation) && (
          <label>
            World-space operand STL
            <input type="file" name="operand" accept=".stl" required />
          </label>
        )}
        <small>
          Uses the applied pose and world mm. Keep the download to relink your edited copy.
        </small>
        <button className="accent">Process and export</button>
      </form>
    </details>
  )
}
