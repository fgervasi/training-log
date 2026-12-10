<script lang="ts">
  // HFmax festlegen; Grundlage für den Vergleich mit dem norwegischen 4×4
  import { enhance } from '$app/forms';

  interface Props {
    hrMax: number | null | undefined;
    own: boolean | undefined;
    form: { hrMaxError?: string } | null | undefined;
  }
  let { hrMax, own, form }: Props = $props();
</script>

<form method="POST" action="?/hrmax" class="row small" use:enhance={() => async ({ update }) => update({ reset: false })}>
  <label class="row">HFmax <input type="number" id="hr-max" name="hr_max" value={own ? hrMax : ''} placeholder={hrMax ? String(Math.round(hrMax)) : '–'} min="120" max="230" style="width: 5.5em" /> bpm</label>
  <button class="btn">Speichern</button>
  {#if own}<button class="btn ghost" name="reset" value="1" title="Wieder aus dem höchsten Lauf-Puls schätzen">Zurücksetzen</button>{/if}
  {#if form?.hrMaxError}<span class="delta-bad">{form.hrMaxError}</span>
  {:else if !own}<span class="muted">Geschätzt aus dem höchsten Lauf-Puls. Besser: Wert aus einem Test, einem Brustgurt oder Garmin eintragen.</span>{/if}
</form>
