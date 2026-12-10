from django.db import migrations, models


def create_global_invoice_counter(apps, schema_editor):
    InvoiceCounter = apps.get_model("invoicing", "InvoiceCounter")
    InvoiceCounter.objects.using(schema_editor.connection.alias).get_or_create(
        fiscal_year="global",
        defaults={"last_number": 0},
    )


class Migration(migrations.Migration):
    dependencies = [
        ("invoicing", "0006_authorised_signature"),
    ]

    operations = [
        migrations.AlterField(
            model_name="companysettings",
            name="invoice_prefix",
            field=models.CharField(default="KE10", max_length=20),
        ),
        migrations.RunPython(create_global_invoice_counter, migrations.RunPython.noop),
    ]
