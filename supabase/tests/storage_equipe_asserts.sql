INSERT INTO storage.objects (bucket_id, name) VALUES ('media', 'base'), ('social-media', 'base'), ('outro', 'base');
CREATE FUNCTION public.conferir(papel text, equipe text, pode boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE b text; n int; inseriu boolean;
BEGIN
  PERFORM set_config('teste.equipe', equipe, true);
  EXECUTE format('SET LOCAL ROLE %I', papel);
  FOREACH b IN ARRAY ARRAY['media', 'social-media'] LOOP
    SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = b AND name = 'base';
    ASSERT (n = 1) = pode, papel || ' listar ' || b;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name) VALUES (b, 'novo-' || papel); inseriu := true;
    EXCEPTION WHEN insufficient_privilege THEN inseriu := false; END;
    ASSERT inseriu = pode, papel || ' enviar ' || b;
    UPDATE storage.objects SET name = name WHERE bucket_id = b; GET DIAGNOSTICS n = ROW_COUNT;
    ASSERT (n > 0) = pode, papel || ' alterar ' || b;
    DELETE FROM storage.objects WHERE bucket_id = b AND name <> 'base'; GET DIAGNOSTICS n = ROW_COUNT;
    ASSERT (n > 0) = pode, papel || ' apagar ' || b;
  END LOOP;
  RESET ROLE;
END $$;
SELECT public.conferir('authenticated', 'sim', true);
SELECT public.conferir('authenticated', 'nao', false);  -- cliente do portal
SELECT public.conferir('anon', 'nao', false);           -- visitante
SELECT 'OK storage' AS resultado;
