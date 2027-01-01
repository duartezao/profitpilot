export default function PartilhaNotFound() {
  return (
    <div className="grid min-h-[80dvh] place-items-center p-6 text-center">
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Este link já não está ativo</h1>
        <p className="text-sm text-muted-foreground">Pede um link novo a quem o partilhou contigo.</p>
      </div>
    </div>
  );
}
