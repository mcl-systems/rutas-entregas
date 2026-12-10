"""Prueba de punta a punta: la página real contra el backend de Apps Script (simulado).
Uso: node tests/servidor-dev.js 8787 &  luego  python3 tests/e2e.py"""
import asyncio, json, urllib.request, re, sys
from playwright.async_api import async_playwright
BASE = 'http://localhost:8787'
def get(p): return json.loads(urllib.request.urlopen(BASE + p).read())
def codigo(correo):
    m = [c for c in get('/__correos') if c.get('to') == correo]
    return re.search(r'(\d{6})', m[-1]['subject']).group(1)

async def entrar(pg, correo):
    await pg.goto(BASE + '/'); await pg.wait_for_selector('#lform')
    await pg.fill('input[name=mail]', correo); await pg.click('#lform .btn.pri')
    await pg.wait_for_selector('#lform2'); await pg.fill('input[name=code]', codigo(correo)); await pg.click('#lform2 .btn.pri')
    await pg.wait_for_selector('#tabs a'); await pg.wait_for_timeout(300)

async def salir(pg):
    await pg.wait_for_timeout(900)
    await pg.click('[data-act=logout]'); await pg.wait_for_selector('#lform')

async def esperar_guardado(pg):
    await pg.wait_for_timeout(500)
    for _ in range(60):
        t = await pg.inner_text('#savest')
        if t.startswith('Guardado'): return t
        if 'Sin guardar' in t: raise Exception('No se guardó')
        await pg.wait_for_timeout(150)
    raise Exception('timeout guardado: ' + t)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1280, 'height': 900})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE + '/'); await pg.wait_for_selector('#lform')
        assert await pg.is_hidden('#demobar'), 'la barra de demo no debe verse'
        await pg.screenshot(path='/tmp/e_login.png')
        # código incorrecto y correo no registrado
        await pg.fill('input[name=mail]', 'nadie@otro.com'); await pg.click('#lform .btn.pri'); await pg.wait_for_timeout(300)
        assert 'no está dado de alta' in await pg.inner_text('#lerr')
        # Registrador
        await entrar(pg, 'carlos@mcl.com.sv'); print('Registrador dentro')
        await pg.click('[data-act=newroute] >> nth=0'); await pg.select_option('select[name=m]', label='José Luis · ruta habitual 4'); await pg.click('#mform .btn.pri')
        await esperar_guardado(pg)
        await pg.click('[data-act=addent]'); await pg.select_option('select[name=clienteId]', label='FREUND'); await pg.select_option('#dirsel', index=1)
        await pg.fill('input[name=doc]', '8262'); await pg.fill('input[name=monto]', '1500'); await pg.set_input_files('input[name=adj]', files=[{'name': 'CCF 8262.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 prueba'}])
        await pg.click('#mform .btn.pri'); await esperar_guardado(pg)
        await pg.click('[data-act=addent]'); await pg.select_option('select[name=clienteId]', label='H&M SOLUTIONS'); await pg.select_option('select[name=tramiteId]', label='Retiro de pago'); await pg.fill('input[name=doc]', '7308'); await pg.click('#mform .btn.pri'); await esperar_guardado(pg)
        await pg.click('[data-act=publish]'); await pg.click('#mform .btn.pri'); await esperar_guardado(pg)
        h = get('/__hojas')
        assert h['Rutas'][0]['estado'] == 'publicada'
        e1 = [e for e in h['Entregas'] if e['doc'] == '8262'][0]
        assert e1['dirId'] == 'c1d2' and e1['adj'][0]['url'].startswith('drive:'), e1
        assert any('Ruta programada' in c['subject'] and c['to'] == 'ventas@mcl.com.sv' for c in get('/__correos'))
        print('Ruta publicada, adjunto en Drive y correo a Ventas OK')
        # registrar resultado parcial y resolver
        await pg.click('[data-act=reg] >> nth=0'); await pg.check('input[name=estatus][value=parc]'); await pg.select_option('select[name=motivo]', index=1)
        await pg.fill('textarea[name=comentario]', 'Faltó una caja'); await pg.fill('input[name=responsable]', 'Karla Méndez'); await pg.fill('input[name=hora]', '10:30'); await pg.click('#mform .btn.pri'); await esperar_guardado(pg)
        await pg.click('[data-act=nav][data-v=pendientes]'); await pg.click('[data-act=resolve]'); await pg.select_option('select[name=tipo]', 'refact'); await pg.fill('textarea[name=detalle]', 'Nueva factura'); await pg.click('#mform .btn.pri'); await esperar_guardado(pg)
        assert get('/__hojas')['Resoluciones'][0]['por'] == 'Carlos Ramírez'
        # completada al segundo intento el mismo día: el regreso se guarda en la hoja
        await pg.click('[data-act=nav][data-v=dia]'); await pg.wait_for_timeout(200)
        await pg.click('tr:has-text("H&M SOLUTIONS") [data-act=reg]'); await pg.check('input[name=estatus][value=comp]'); await pg.select_option('select[name=regresos]', '1')
        await pg.select_option('select[name=vm1]', index=1); await pg.fill('input[name=vh1]', '09:15'); await pg.click('#mform .btn.pri'); await esperar_guardado(pg)
        e2 = [e for e in get('/__hojas')['Entregas'] if e['estatus'] == 'comp'][0]
        assert len(e2['visitas']) == 1 and e2['visitas'][0]['hora'] == '09:15', e2
        print('Regreso del mismo día guardado OK')
        # recargar mantiene la sesión
        await pg.reload(); await pg.wait_for_selector('#tabs a'); print('Sesión se mantiene al recargar OK')
        await salir(pg)
        # Auditor 1: primera validación (monto 1500 ≥ 1000)
        await entrar(pg, 'armando@mcl.com.sv')
        await pg.click('[data-act=nav][data-v=pendientes]'); await pg.select_option('[data-f="pf.est"]', 'por_validar')
        await pg.click('[data-act=validate]'); await pg.check('input[name=d][value=ok]'); await pg.click('#mform .btn.pri'); await esperar_guardado(pg)
        r = get('/__hojas')['Resoluciones'][0]; assert r['estado'] == 'por_validar' and r['val1']['por'] == 'Armando', r
        assert await pg.locator('[data-act=validate]').count() == 0
        await salir(pg)
        await entrar(pg, 'sofia@mcl.com.sv')
        await pg.click('[data-act=nav][data-v=pendientes]'); await pg.select_option('[data-f="pf.est"]', 'por_validar')
        await pg.click('[data-act=validate]'); await pg.check('input[name=d][value=ok]'); await pg.click('#mform .btn.pri'); await esperar_guardado(pg)
        r = get('/__hojas')['Resoluciones'][0]; assert r['estado'] == 'validada' and r['valPor'] == 'Sofía López', r
        print('Doble validación con dos auditores OK')
        await pg.click('[data-act=nav][data-v=auditoria]'); await pg.click('[data-act=atab][data-v=hallazgos] >> nth=0'); await pg.click('[data-act=hnew]')
        await pg.fill('input[name=titulo]', 'Prueba de hallazgo'); await pg.fill('input[name=responsable]', 'Carlos Ramírez'); await pg.click('#mform .btn.pri'); await esperar_guardado(pg)
        assert get('/__hojas')['Hallazgos'][0]['por'] == 'Sofía López'
        await pg.screenshot(path='/tmp/e_aud.png', full_page=True)
        await salir(pg)
        # Ventas: ve la ruta, sin resultados, con el adjunto de programación
        await entrar(pg, 'ventas@mcl.com.sv'); await pg.wait_for_selector('.week')
        await pg.click('[data-act=expall]'); await pg.wait_for_timeout(200)
        txt = await pg.inner_text('#app'); assert 'FREUND' in txt and 'Parcial' not in txt and 'Karla' not in txt, txt[:600]
        await pg.click('text=CCF 8262'); await pg.wait_for_selector('#mform')
        ft = await pg.inner_text('#mform'); assert 'CCF 8262.pdf' in ft, ft
        await pg.screenshot(path='/tmp/e_ventas.png')
        await pg.click('[data-act=mclose]'); await salir(pg)
        # alta automática por dominio
        await entrar(pg, 'maria.lopez@mcl.com.sv'); assert 'Ventas' in await pg.inner_text('#who')
        print('Ventas y alta por dominio OK')
        print('ERRORES DE PÁGINA:', errs); await b.close()
        if errs: sys.exit(1)
asyncio.run(main())
