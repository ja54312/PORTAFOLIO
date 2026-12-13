import Seccion from '@/components/elements/Seccion'
import OrbRunner from '@/components/orb-runner/OrbRunner'

export default function Minijuego() {
  return (
    <Seccion
      id="minijuego"
      numero="05"
      titulo="Un minijuego"
      bajada="Hecho con three.js. Esquiva los bloques y recoge los cristales."
    >
      <OrbRunner accent="#4f8cff" background="#0a0b0f" />
    </Seccion>
  )
}
