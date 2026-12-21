import Snowfall from 'react-snowfall'

import snowfallStyles from './SnowEffect.css?inline'

const snowflake = document.createElement('img')
snowflake.src = '/assets/snowflake.png'

export default function SnowEffect() {
  return (
    <div aria-hidden="true" className="snowfall-overlay">
      {/* Keep the styles with the canvas across Astro navigation. */}
      <style>{snowfallStyles}</style>
      <Snowfall
        changeFrequency={400}
        opacity={[0.3, 0.8]}
        radius={[6.0, 10.0]}
        speed={[0.5, 0.75]}
        wind={[-0.5, 1.5]}
        rotationSpeed={[-0.5, 0.5]}
        images={[snowflake]}
        snowflakeCount={50}
      />
    </div>
  )
}
